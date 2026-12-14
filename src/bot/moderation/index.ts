import { ChannelType, MessageFlags, PermissionFlagsBits, type ChatInputCommandInteraction, type Client, type Guild, type GuildMember, type NewsChannel, type TextChannel, type ThreadChannel } from "discord.js";
import { stmt } from "../../db/statements.ts";
import { withTransaction } from "../../db/database.ts";
import { hasRecentPunishment } from "../../db/automod.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { logger } from "../../lib/logger.ts";
import { isMissingDiscordResource } from "../../lib/errors.ts";
import { runtime } from "../runtime/registry.ts";
import { addMetric } from "../metrics.ts";
import { time } from "../../lib/perf.ts";
import { clearBotAction, emitLog, markBotAction } from "../logging/index.ts";
import { offerAppeal } from "../appeals/index.ts";
import { appealPunishmentTypes } from "../../lib/appeals.ts";
import { clearWarns } from "../../lib/warns.ts";
import { DAY_MS } from "../../lib/constants.ts";
import { guildTr } from "../../lib/i18n/bot.ts";
import { trModeration } from "../../lib/i18n/bot/moderation.ts";
import type { LogType } from "../../lib/logging/registry.ts";
function canTarget(actor: GuildMember, target: GuildMember) {
  const above = actor.guild.ownerId === actor.id || actor.roles.highest.position > target.roles.highest.position;
  return actor.id !== target.id && above && target.manageable;
}
async function fetchModerationTarget(guild: Guild, userId: string): Promise<GuildMember | null> {
  try { return await guild.members.fetch(userId); }
  catch (error) {
    if (isMissingDiscordResource(error, "member")) return null;
    throw error;
  }
}
type PunishmentInput = { guildId: string; guildName: string; userId: string; type: string; reason: string };
function recordPunishment(input: PunishmentInput): number | null {
  try {
    const result = stmt.moderationInsert.run(input.guildId, input.userId, input.type, input.reason, Date.now());
    addMetric(input.guildId, "moderation");
    return Number(result.lastInsertRowid);
  } catch (error) {
    logger.warn("[MOD] Не удалось записать наказание", input.guildId, input.userId, input.type, error);
    return null;
  }
}
function offerAppealFor(client: Client, input: PunishmentInput, punishmentId: number): void {
  const appealType = appealPunishmentTypes.find(type => type === input.type);
  if (appealType) void offerAppeal(client, { punishmentId, guildId: input.guildId, guildName: input.guildName, userId: input.userId, reason: input.reason, appealType });
}

export function recordPunishmentAndOffer(client: Client, input: PunishmentInput): number | null {
  const punishmentId = recordPunishment(input);
  if (punishmentId !== null) offerAppealFor(client, input, punishmentId);
  return punishmentId;
}
export function recordPunishmentOnceAndOffer(client: Client, input: PunishmentInput): { id: number; created: boolean } | null {
  const withinMs = 10_000;
  try {
    const existing = hasRecentPunishment(input.guildId, input.userId, input.type, Date.now() - withinMs);
    if (existing !== null) return { id: existing, created: false };
    const created = withTransaction(() => {
      const raced = hasRecentPunishment(input.guildId, input.userId, input.type, Date.now() - withinMs);
      if (raced !== null) return { id: raced, created: false };
      const result = stmt.moderationInsert.run(input.guildId, input.userId, input.type, input.reason, Date.now());
      addMetric(input.guildId, "moderation");
      return { id: Number(result.lastInsertRowid), created: true };
    });
    if (created.created) offerAppealFor(client, input, created.id);
    return created;
  } catch (error) {
    logger.warn("[MOD] Не удалось записать наказание автоматизации", input.guildId, input.userId, input.type, error);
    return null;
  }
}
type ModerationSpec = { logType?: LogType; channelAction?: "purge" | "slowmode" | "lock" | "unlock" };
export async function moderate(i: ChatInputCommandInteraction, spec: ModerationSpec) {
  const t = guildTr(trModeration, i.guildId ?? "");
  if (!i.guild || !i.member) return void i.reply({ content: t("notGuild"), flags: MessageFlags.Ephemeral }).catch(() => null);
  if (!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return void i.reply({ content: t("noPermsSelf"), flags: MessageFlags.Ephemeral }).catch(() => null);
  const command = i.commandName;
  try {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
  } catch (error) {
    logger.warn("Не удалось подтвердить команду модерации:", command, i.guildId, error);
    return;
  }
  try {
    if (command === "clearwarn") return clearWarnsCommand(i);
    if (spec.channelAction) return channelAction(i, spec.channelAction);
    const user = i.options.getUser("user", true);
    const reason = i.options.getString("reason") ?? t("noReason");
    if (command === "warnings") {
      const rows = stmt.warns.all(i.guildId, user.id);
      const lines = rows.slice(0, 20).map((x, n) => `${n + 1}. ${(x.reason ?? "").slice(0, 180)} — <t:${Math.floor(x.created_at / 1000)}:d>`);
      const content = rows.length
        ? `${lines.join("\n")}${rows.length > lines.length ? `\n… +${rows.length - lines.length}` : ""}`
        : t("warnListEmpty");
      return i.editReply({ content: content.slice(0, 2000) });
    }
    if (command === "warn") {
      const target = await fetchModerationTarget(i.guild, user.id);
      if (target && !canTarget(i.member as GuildMember, target)) return i.editReply({ content: t("noPermsTarget") });
      if (recordPunishmentAndOffer(i.client, { guildId: i.guildId!, guildName: i.guild.name, userId: user.id, type: "warn", reason }) === null) {
        return i.editReply({ content: t("noPermsGeneric") });
      }
      emitLog({ type: "member_warn", guildId: i.guildId!, targetId: user.id, targetName: user.username, targetAvatar: user.displayAvatarURL({ size: 64 }), actorId: i.user.id, reason, at: Date.now() });
      return i.editReply(`✅ ${command}: ${user.username}`);
    }
    const logType = spec.logType;
    const timeoutMinutes = command === "timeout" ? Math.max(1, i.options.getInteger("minutes") ?? 10) : 0;
    try {
      const target = await fetchModerationTarget(i.guild, user.id);
      if (command === "ban") {
        if (target) {
          if (!canTarget(i.member as GuildMember, target)) return i.editReply({ content: t("noPermsTarget") });
          if (logType) markBotAction(i.guildId!, logType, user.id);
          await target.ban({ reason });
        } else {
          if (logType) markBotAction(i.guildId!, logType, user.id);
          await i.guild.bans.create(user.id, { reason });
        }
      } else {
        if (!target || !canTarget(i.member as GuildMember, target)) return i.editReply({ content: t("noPermsTarget") });
        if (logType) markBotAction(i.guildId!, logType, user.id);
        if (command === "kick") await target.kick(reason);
        if (command === "timeout") await target.timeout(timeoutMinutes * 60_000, reason);
        if (command === "untimeout") await target.timeout(null, reason);
      }
    } catch (error) {
      if (logType) clearBotAction(i.guildId!, logType, user.id);
      throw error;
    }
    recordPunishmentAndOffer(i.client, { guildId: i.guildId!, guildName: i.guild.name, userId: user.id, type: command, reason });
    if (logType) {
      const timeout = command === "timeout"
        ? { timeoutSeconds: timeoutMinutes * 60 }
        : command === "untimeout"
          ? { timeoutSeconds: 0, expiresAt: null }
          : {};
      emitLog({ type: logType, guildId: i.guildId!, targetId: user.id, targetName: user.username, targetAvatar: user.displayAvatarURL({ size: 64 }), actorId: i.user.id, reason, at: Date.now(), ...timeout, ...(command === "timeout" ? { expiresAt: Date.now() + timeoutMinutes * 60_000 } : {}) });
    }
    return i.editReply(`✅ ${command}: ${user.username}`);
  } catch (error) {
    logger.warn("Команда модерации не выполнена:", i.commandName, i.guildId, error);
    return void i.editReply({ content: t("noPermsGeneric") }).catch(() => null);
  }
}
async function clearWarnsCommand(i: ChatInputCommandInteraction) {
  const t = guildTr(trModeration, i.guildId ?? "");
  const user = i.options.getUser("user");
  const all = i.options.getBoolean("all") ?? false;
  if (!user && !all) return i.editReply({ content: t("clearwarnNeedTarget") });
  if (user && all) return i.editReply({ content: t("clearwarnExclusive") });
  if (user) {
    const target = await fetchModerationTarget(i.guild!, user.id);
    if (target && !canTarget(i.member as GuildMember, target)) return i.editReply({ content: t("noPermsTarget") });
  }
  const removed = clearWarns(i.guildId!, user?.id ?? null);
  if (!removed) return i.editReply({ content: user ? t("clearwarnNoneUser",{user:user.username}) : t("warnListEmpty") });
  emitLog({ type: "member_warn_clear", guildId: i.guildId!, targetId: user?.id ?? null, targetName: user?.username ?? null, targetAvatar: user?.displayAvatarURL({ size: 64 }) ?? null, all: !user, count: removed, actorId: i.user.id, at: Date.now() });
  return i.editReply({ content: t("clearwarnDone", { n: String(removed), target: user ? ` (${user.username})` : t("targetAll") }) });
}
async function channelAction(i: ChatInputCommandInteraction, action: NonNullable<ModerationSpec["channelAction"]>) {
  const t = guildTr(trModeration, i.guildId ?? "");
  const channel = i.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return i.editReply({ content: t("needTextChannel") });
  const text = channel as TextChannel;
  if (action === "purge") {
    const amount = i.options.getInteger("amount", true);
    const messages = await text.messages.fetch({ limit: amount });
    const recent = messages.filter(m => Date.now() - m.createdTimestamp < 14 * DAY_MS);
    await text.bulkDelete(recent, true);
    emitLog({ type: "message_purge", guildId: i.guildId!, targetIsChannel: true, targetId: text.id, channelId: text.id, channelName: text.name, actorId: i.user.id, count: recent.size, at: Date.now() });
    return i.editReply({ content: t("purgeDone",{n:String(recent.size)}) });
  }
  if (action === "slowmode") await text.setRateLimitPerUser(i.options.getInteger("seconds", true));
  if (action === "lock") await text.permissionOverwrites.edit(i.guild!.roles.everyone, { SendMessages: false });
  if (action === "unlock") await text.permissionOverwrites.edit(i.guild!.roles.everyone, { SendMessages: null });
  return i.editReply(t("channelUpdated"));
}

const userPurges = new Map<string, { cutoff: number; requeue: boolean; promise: Promise<number> }>();
const PURGE_COOLDOWN_MS = 60_000;
const recentPurges = new Map<string, number>();

export function purgeUserMessages(guild: Guild, userId: string, hours: number): Promise<number> {
  const key = `${guild.id}:${userId}`;
  const last = recentPurges.get(key);
  if (last !== undefined && Date.now() - last < PURGE_COOLDOWN_MS) return Promise.resolve(0);
  const cutoff = Date.now() - Math.min(hours * 3_600_000, 14 * DAY_MS);
  const active = userPurges.get(key);
  if (active) { active.cutoff = Math.min(active.cutoff, cutoff); active.requeue = true; return active.promise; }
  const state: { cutoff: number; requeue: boolean; promise: Promise<number> } = { cutoff, requeue: false, promise: Promise.resolve(0) };
  state.promise = (async () => {
    let deleted = 0;
    try {
      do {
        state.requeue = false;
        deleted += await purgeMessages(guild, userId, state.cutoff);
      } while (state.requeue);
    } catch (error) {
      logger.warn("[PURGE] Чистка сообщений прервана", guild.id, userId, error);
    } finally {
      userPurges.delete(key);
      recentPurges.set(key, Date.now());
    }
    return deleted;
  })();
  userPurges.set(key, state);
  return state.promise;
}

runtime.timer("moderation:purges", 60_000, "MODERATION:PURGES", () => {
  const now = Date.now();
  for (const [key, at] of recentPurges) if (now - at > PURGE_COOLDOWN_MS * 4) recentPurges.delete(key);
});

async function purgeMessages(guild: Guild, userId: string, cutoff: number): Promise<number> {
  const started = performance.now();
  let deleted = 0;
  const channels = ([...guild.channels.cache.values()].filter(
    channel => channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement || channel.isThread(),
  ) as (TextChannel | NewsChannel | ThreadChannel)[]);
  const CONCURRENCY = 5;
  for (let i = 0; i < channels.length; i += CONCURRENCY) {
    const chunk = channels.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      chunk.map(async channel => {
        let deletedInChannel = 0;
        let before: string | undefined;
        for (let page = 0; page < 5; page++) {
          const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
          if (!batch || batch.size === 0) break;
          const oldest = batch.last()!;
          before = oldest.id;
          const targets = batch.filter(message => message.author.id === userId && message.createdTimestamp >= cutoff);
          if (targets.size > 0) {
            const removed = await channel.bulkDelete(targets, true).catch((error: unknown) => {
              logger.warn("[PURGE] Не удалось удалить сообщения", guild.id, channel.id, error);
              return null;
            });
            deletedInChannel += removed?.size ?? 0;
          }
          if (oldest.createdTimestamp < cutoff) break;
        }
        return deletedInChannel;
      }),
    );
    for (const r of results) if (r.status === "fulfilled") deleted += r.value;
    if (i + CONCURRENCY < channels.length) await sleep(100);
  }
  time("purge.messages", performance.now() - started);
  return deleted;
}
