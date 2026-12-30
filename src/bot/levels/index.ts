import { EmbedBuilder, Events, MessageFlags, type Client, type Guild, type Interaction, type Message, type VoiceState } from "discord.js";
import { withTransaction } from "../../db/database.ts";
import { aliveGuildIds, dmAllowed, isForeignKeyError, stmt } from "../../db/statements.ts";
import { logger } from "../../lib/logger.ts";
import { failInteraction, guard } from "../../lib/errors.ts";
import { createKeyedLock } from "../../lib/cache.ts";
import { levelFromXp, levelProgress, rewardAtLevel, type LevelReward, type LevelSettings } from "../../lib/levels.ts";
import { levelRewardsFor, levelSettingsFor } from "../../settings/index.ts";
import { guildLang, guildTr, levelsTr } from "../../lib/i18n.ts";
import { BRAND_COLOR } from "../../lib/colors.ts";
import { progressBar, userRef } from "../../lib/format.ts";
import { resolveChannel } from "../logging/index.ts";
import { fetchMember, fetchMemberFresh } from "../utils/members.ts";
import { createCleanupGate } from "../../lib/server-cleanup.ts";
import { on, onOnce, runtime } from "../runtime/registry.ts";
import { achievementMetricActive, evaluateActivityAchievements } from "../../lib/achievements/service.ts";

type PendingXp = { guildId: string; userId: string; xp: number; messages: number; voiceSeconds: number };
type LevelUp = { guildId: string; userId: string; level: number };

const FLUSH_INTERVAL = 5_000;
const VOICE_INTERVAL = 60_000;
const COOLDOWN_RETENTION_MS = 3_600_000;
const BAR_SIZE = 12;

const pending = new Map<string, PendingXp>();
const cleanupGate = createCleanupGate(new Set(["levels"]));
const messageCooldowns = new Map<string, number>();
const voiceSessions = new Map<string, { guildId: string; userId: string; channelId: string }>();
const rewardLocks = createKeyedLock();
const pendingRewards = new Set<Promise<void>>();
let levelFlushFailures = 0;

const keyFor = (guildId: string, userId: string) => `${guildId}:${userId}`;

function addPending(guildId: string, userId: string, xp: number, messages: number, voiceSeconds: number): void {
  const entry = pending.getOrInsertComputed(keyFor(guildId, userId), () => ({ guildId, userId, xp: 0, messages: 0, voiceSeconds: 0 }));
  entry.xp += xp;
  entry.messages += messages;
  entry.voiceSeconds += voiceSeconds;
}

export function flushLevels(): LevelUp[] {
  if (!pending.size) return [];
  const entries = [...pending.values()];
  pending.clear();
  const levelUps: LevelUp[] = [];
  const cleaned = new Set<string>();
  cleanupGate.begin();
  try {
    const settingsByGuild = new Map<string, LevelSettings>();
    for (const guildId of new Set(entries.map(entry => entry.guildId))) settingsByGuild.set(guildId, levelSettingsFor(guildId));
    withTransaction(() => {
      for (const [guildId, guildEntries] of Map.groupBy(entries, entry => entry.guildId)) {
        if (cleanupGate.check(guildId)) {
          cleaned.add(guildId);
          continue;
        }
        const settings = settingsByGuild.get(guildId)!;
        const rows = new Map(
          stmt.levelRowsFor.all(guildId, JSON.stringify(guildEntries.map(entry => entry.userId)))
            .map(row => [row.user_id, row]),
        );
        for (const entry of guildEntries) {
          const row = rows.get(entry.userId);
          const newXp = (row?.xp ?? 0) + entry.xp;
          const newLevel = levelFromXp(newXp, settings.base_xp, settings.growth_percent);
          stmt.levelUpsert.run({ guild_id: entry.guildId, user_id: entry.userId, xp: entry.xp, level: newLevel, messages: entry.messages, voice_seconds: entry.voiceSeconds });
          if (newLevel > (row?.level ?? 0)) levelUps.push({ guildId: entry.guildId, userId: entry.userId, level: newLevel });
        }
      }
    });
  } catch (error) {
    const missing = isForeignKeyError(error) ? missingGuilds(entries) : null;
    for (const entry of entries) if (!missing?.has(entry.guildId) && !cleaned.has(entry.guildId)) addPending(entry.guildId, entry.userId, entry.xp, entry.messages, entry.voiceSeconds);
    levelFlushFailures = logger.warnEvery(levelFlushFailures, 12, "[LEVELS] Не удалось слить XP — повторю позже", error);
    return [];
  } finally {
    cleanupGate.commit();
  }
  levelFlushFailures = 0;
  try {
    for (const [guildId, guildEntries] of Map.groupBy(entries, entry => entry.guildId)) {
      evaluateActivityAchievements(guildId, guildEntries.map(entry => entry.userId));
    }
  } catch (error) {
    logger.warn("[ACHIEVEMENTS] Не удалось обновить прогресс достижений", error);
  }
  return levelUps;
}

function missingGuilds(entries: PendingXp[]): Set<string> | null {
  try {
    const alive = aliveGuildIds();
    return new Set(entries.map(entry => entry.guildId).filter(id => !alive.has(id)));
  } catch {
    // Unknown guild state: keep all pending XP and retry later.
    return null;
  }
}

function handleMessage(message: Message): void {
  if (!message.guild || message.author.bot || message.system) return;
  const settings = levelSettingsFor(message.guild.id);
  const xpEnabled = settings.enabled && settings.xp_per_message > 0;
  const trackAchievements = achievementMetricActive(message.guild.id, "messages");
  if (!xpEnabled && !trackAchievements) return;
  if (settings.ignored_channel_ids.includes(message.channelId)) return;
  if (settings.ignored_role_ids.length && message.member?.roles.cache.some(role => settings.ignored_role_ids.includes(role.id))) return;
  const content = message.content.trim();
  if (!content || content.length < settings.min_message_length) return;
  const cooldownMs = xpEnabled ? settings.message_cooldown_seconds * 1000 : 0;
  if (cooldownMs > 0) {
    const key = keyFor(message.guild.id, message.author.id);
    const now = Date.now();
    if (now - (messageCooldowns.get(key) ?? 0) < cooldownMs) return;
    messageCooldowns.set(key, now);
  }
  addPending(message.guild.id, message.author.id, xpEnabled ? settings.xp_per_message : 0, 1, 0);
}

function handleVoiceState(oldState: VoiceState, newState: VoiceState): void {
  const guild = newState.guild;
  const key = keyFor(guild.id, newState.id);
  if (!newState.channelId || newState.member?.user.bot) { voiceSessions.delete(key); return; }
  // Mute/deafen updates should not rewrite an existing session, but they must
  // be able to recreate one lost after a reconnect or a transient cache miss.
  if (oldState.channelId === newState.channelId && voiceSessions.get(key)?.channelId === newState.channelId) return;
  voiceSessions.set(key, { guildId: guild.id, userId: newState.id, channelId: newState.channelId });
}

function tickVoice(client: Client): void {
  const now = Date.now();
  for (const [key, at] of messageCooldowns) if (now - at > COOLDOWN_RETENTION_MS) messageCooldowns.delete(key);
  const humansByChannel = new Map<string, number>();
  const settingsByGuild = new Map<string, ReturnType<typeof levelSettingsFor>>();
  const settingsFor = (guildId: string) => {
    let settings = settingsByGuild.get(guildId);
    if (!settings) { settings = levelSettingsFor(guildId); settingsByGuild.set(guildId, settings); }
    return settings;
  };
  for (const [key, session] of voiceSessions) {
    const guild = client.guilds.cache.get(session.guildId);
    const channel = guild?.channels.cache.get(session.channelId);
    if (!guild || !channel?.isVoiceBased()) { voiceSessions.delete(key); continue; }
    const member = channel.members.get(session.userId);
    // A cached member can stay in guild.members after leaving the channel, so
    // verify membership through the channel itself.
    if (!member || member.voice.channelId !== channel.id) { voiceSessions.delete(key); continue; }
    if (member.user.bot || guild.afkChannelId === channel.id) continue;
    const voice = member.voice;
    if (voice.selfMute || voice.selfDeaf || voice.serverMute || voice.serverDeaf) continue;
    const channelKey = `${guild.id}:${channel.id}`;
    let humans = humansByChannel.get(channelKey);
    if (humans === undefined) {
      humans = channel.members.filter(entry => !entry.user.bot).size;
      humansByChannel.set(channelKey, humans);
    }
    if (humans < 2) continue;
    const settings = settingsFor(guild.id);
    const xpEnabled = settings.enabled && settings.xp_per_voice_minute > 0;
    const trackAchievements = achievementMetricActive(guild.id, "voice_seconds");
    if (!xpEnabled && !trackAchievements) continue;
    if (settings.ignored_channel_ids.includes(channel.id)) continue;
    if (settings.ignored_role_ids.length && member.roles.cache.some(role => settings.ignored_role_ids.includes(role.id))) continue;
    addPending(guild.id, session.userId, xpEnabled ? settings.xp_per_voice_minute : 0, 0, 60);
  }
}

async function applyRewards(guild: Guild, userId: string, level: number, rewards: LevelReward[]): Promise<void> {
  const target = rewardAtLevel(rewards, level);
  if (!target) return;
  const member = await fetchMemberFresh(guild, userId, guild.members.cache.get(userId) ?? null);
  if (!member) return;
  // Validate the target before removing anything: a deleted/misconfigured reward
  // must not strip the previous reward role.
  const role = guild.roles.cache.get(target.role_id);
  if (!role || !role.editable) { logger.warn("[LEVELS] Роль награды недоступна или выше роли бота", guild.id, target.role_id); return; }
  if (!member.roles.cache.has(target.role_id)) {
    const added = await member.roles.add(role).then(() => true, error => {
      logger.warn("[LEVELS] Не удалось выдать роль за уровень", guild.id, error);
      return false;
    });
    if (!added) return;
  }
  for (const reward of rewards) {
    if (reward.role_id === target.role_id || reward.level >= target.level || !member.roles.cache.has(reward.role_id)) continue;
    const oldRole = guild.roles.cache.get(reward.role_id);
    if (oldRole?.editable) await member.roles.remove(oldRole).catch(error => logger.warn("[LEVELS] Не удалось снять роль награды", guild.id, error));
  }
}

async function notifyLevelUp(client: Client, guild: Guild, settings: LevelSettings, up: LevelUp): Promise<void> {
  if (settings.notify_mode === "off") return;
  const text = levelsTr(guildLang(guild.id), "levelUp", { user: userRef(up.userId), level: String(up.level), server: guild.name });
  if (settings.notify_mode === "dm") {
    if (dmAllowed(up.userId, "dm_levels")) void client.users.send(up.userId, text).catch(() => null);
    return;
  }
  if (settings.notify_channel_id) {
    const channel = await resolveChannel(settings.notify_channel_id);
    if (channel) await channel.send({ content: text, allowedMentions: { parse: [], users: [up.userId] } }).catch(error => logger.warn("[LEVELS] Не удалось отправить уведомление об уровне", guild.id, error));
  }
}

export async function applyLevelUps(client: Client, levelUps: LevelUp[]): Promise<void> {
  const rewardsByGuild = new Map<string, LevelReward[]>();
  for (const up of levelUps) {
    const guild = client.guilds.cache.get(up.guildId);
    if (!guild) continue;
    const settings = levelSettingsFor(guild.id);
    const rewards = rewardsByGuild.getOrInsertComputed(guild.id, () => levelRewardsFor(guild.id));
    if (rewards.length) {
      const task = rewardLocks(`${guild.id}:${up.userId}`, () => applyRewards(guild, up.userId, up.level, rewards))
        .catch(error => logger.warn("[LEVELS] Не удалось применить награды за уровень", guild.id, up.userId, error));
      pendingRewards.add(task);
      void task.finally(() => pendingRewards.delete(task));
    }
    await notifyLevelUp(client, guild, settings, up);
  }
}

function purgeLevelsGuild(guildId: string): void {
  const prefix = `${guildId}:`;
  // Keep pending XP: GuildDelete retains guild data, and the next flush persists
  // the last window. A real wipe is rejected by the guild FK.
  for (const key of [...voiceSessions.keys()]) if (key.startsWith(prefix)) voiceSessions.delete(key);
  for (const key of [...messageCooldowns.keys()]) if (key.startsWith(prefix)) messageCooldowns.delete(key);
}

function seedGuildVoiceSessions(guild: Guild): void {
  for (const channel of guild.channels.cache.values()) {
    if (!channel.isVoiceBased()) continue;
    for (const member of channel.members.values()) {
      if (!member.user.bot) voiceSessions.set(keyFor(guild.id, member.id), { guildId: guild.id, userId: member.id, channelId: channel.id });
    }
  }
}

function seedVoiceSessions(client: Client): void {
  for (const guild of client.guilds.cache.values()) seedGuildVoiceSessions(guild);
}

export function registerLevels(client: Client): void {
  on(client, Events.MessageCreate, "LEVELS", handleMessage);
  on(client, Events.VoiceStateUpdate, "LEVELS_VOICE", handleVoiceState);
  on(client, Events.GuildCreate, "LEVELS_GUILD_READY", guild => seedGuildVoiceSessions(guild));
  on(client, Events.GuildDelete, "LEVELS_PURGE", guild => purgeLevelsGuild(guild.id));
  onOnce(client, Events.ClientReady, "LEVELS_READY", () => seedVoiceSessions(client));
  runtime.timer("levels:flush", FLUSH_INTERVAL, "LEVELS:FLUSH", () => {
    const levelUps = flushLevels();
    if (levelUps.length) guard("LEVELS", () => applyLevelUps(client, levelUps));
  });
  runtime.timer("levels:voice", VOICE_INTERVAL, "LEVELS:VOICE", () => tickVoice(client));
}

export function stopLevels(): void {
  runtime.clearTimer("levels:flush");
  runtime.clearTimer("levels:voice");
}

export async function flushRewards(): Promise<void> {
  while (pendingRewards.size) await Promise.allSettled([...pendingRewards]);
}

export async function handleLevelCommand(i: Interaction): Promise<boolean> {
  if (!i.isChatInputCommand() || (i.commandName !== "lvl" && i.commandName !== "top")) return false;
  const t = guildTr(levelsTr, i.guildId ?? "");
  const reply = (content: string) => i.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
  try {
    if (!i.inGuild() || !i.guild) {
      await reply(t("notGuild"));
      return true;
    }
    const guild = i.guild;
    const settings = levelSettingsFor(guild.id);
    if (!settings.enabled) {
      await reply(t("disabled"));
      return true;
    }
    if (i.commandName === "top") {
      const rows = stmt.levelTop.all(guild.id, 10);
      const embed = new EmbedBuilder().setColor(BRAND_COLOR).setTitle(t("topTitle"));
      if (!rows.length) embed.setDescription(t("topEmpty"));
      else embed.setDescription(rows.map((row, index) => t("topLine", { rank: String(index + 1), user: userRef(row.user_id), level: String(levelFromXp(row.xp, settings.base_xp, settings.growth_percent)), xp: String(row.xp) })).join("\n"));
      await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return true;
    }
    const user = i.options.getUser("user") ?? i.user;
    const member = await fetchMember(guild, user.id);
    if (!member) {
      await reply(t("memberNotFound"));
      return true;
    }
    const row = stmt.levelRow.get(guild.id, member.id);
    const xp = row?.xp ?? 0;
    const progress = levelProgress(xp, settings.base_xp, settings.growth_percent);
    const rank = stmt.levelRank.get(guild.id, xp)!.rank;
    const voiceSeconds = row?.voice_seconds ?? 0;
    const embed = new EmbedBuilder()
      .setColor(BRAND_COLOR)
      .setTitle(t("title", { user: member.displayName }))
      .addFields(
        { name: t("fieldLevel"), value: String(progress.level), inline: true },
        { name: t("fieldRank"), value: t("rankValue", { rank: String(rank) }), inline: true },
        { name: t("fieldTotalXp"), value: String(xp), inline: true },
        { name: t("fieldProgress"), value: progress.needed > 0 ? `${progressBar(progress.current, progress.needed, BAR_SIZE, true)}\n${t("progressValue", { a: String(progress.current), b: String(progress.needed) })}` : t("maxLevelValue"), inline: false },
        { name: t("fieldMessages"), value: String(row?.messages ?? 0), inline: true },
        { name: t("fieldVoice"), value: t("voiceTime", { h: String(Math.floor(voiceSeconds / 3600)), m: String(Math.floor((voiceSeconds % 3600) / 60)) }), inline: true },
      );
    await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return true;
  } catch (error) {
    failInteraction("[LEVELS] Команда уровня не выполнена", i, error, t("genericError"), i.guildId ?? "dm");
    return true;
  }
}
