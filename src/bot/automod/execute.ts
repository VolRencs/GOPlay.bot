import { ChannelType, PermissionFlagsBits, type Client, type Guild, type GuildMember, type NewsChannel, type TextChannel, type ThreadChannel } from "discord.js";
import { DAY_MS, MAX_TIMEOUT_SECONDS } from "../../lib/constants.ts";
import type { AutomodSettings, Punishment, Rule } from "../../lib/automod/rules.ts";
import { punishmentLabel } from "../../lib/labels.ts";
import { countRecentAutomodPunishments, recordAutomodEvent } from "../../lib/automod/repository.ts";
import { addMetric } from "../metrics.ts";
import { emitLog, markBotAction } from "../logging/index.ts";
import { punish, recordPunishmentOnceAndOffer } from "../moderation/index.ts";
import { automodTr, guildLang, trFor } from "../../lib/i18n.ts";
import { fetchMemberCached } from "../utils/members.ts";
import { logger } from "../../lib/logger.ts";
import { claimPunishment, escalatedTimeoutMs, releasePunishment } from "../../lib/automod/evaluate.ts";

export function isExemptMember(member: GuildMember, settings: AutomodSettings): boolean {
  if (member.user.bot) return true;
  if (member.id === member.guild.ownerId) return true;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  return settings.exemptRoleIds.some(roleId => member.roles.cache.has(roleId));
}

export function isExemptChannel(channelId: string, settings: AutomodSettings): boolean {
  return settings.exemptChannelIds.includes(channelId);
}

type DeleteRef = { id: string; channelId: string };

export async function deleteMessages(guild: Guild, refs: readonly DeleteRef[]): Promise<number> {
  let deleted = 0;
  for (const [channelId, entries] of Map.groupBy(refs, ref => ref.channelId)) {
    const channel = guild.channels.cache.get(channelId);
    if (!channel) continue;
    if (channel.isThread()) {
      const thread = channel as ThreadChannel;
      for (const entry of entries) {
        markBotAction(guild.id, "message_delete", entry.id);
        const message = await thread.messages.fetch(entry.id).catch(() => null);
        if (message && await message.delete().then(() => true, () => false)) deleted++;
      }
      continue;
    }
    if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) continue;
    const text = channel as TextChannel | NewsChannel;
    const ids = [...new Set(entries.map(entry => entry.id))];
    for (const id of ids) markBotAction(guild.id, "message_delete", id);
    if (ids.length === 1) {
      const message = await text.messages.fetch(ids[0]!).catch(() => null);
      if (message && await message.delete().then(() => true, () => false)) deleted++;
      continue;
    }
    for (let index = 0; index < ids.length; index += 100) {
      const removed = await text.bulkDelete(ids.slice(index, index + 100), true).catch((error: unknown) => {
        logger.warn("[AUTOMOD] Не удалось удалить сообщения", guild.id, channelId, error);
        return null;
      });
      deleted += removed?.size ?? 0;
    }
  }
  return deleted;
}

type PunishmentResult = { action: Punishment; applied: boolean };
type ActivePunishment = Exclude<Punishment, "none">;

function assertNever(value: never): never {
  throw new Error(`Unhandled automod punishment: ${String(value)}`);
}

export async function enforcePunishment(client: Client, guild: Guild, rule: Rule, userId: string, reason: string, settings: AutomodSettings, windowMs: number, nativeTimeoutApplied = false): Promise<{ attempted: boolean; result: PunishmentResult }> {
  const key = `${guild.id}:${userId}:${rule.kind}`;
  const punishment = rule.punishment;
  if (punishment === "none") return { attempted: false, result: { action: "none", applied: false } };
  const attempted = claimPunishment(key, windowMs);
  let result: PunishmentResult = { action: "none", applied: false };
  if (attempted) result = await applyPunishment(client, guild, rule, punishment, userId, reason, settings, nativeTimeoutApplied);
  if (attempted && !result.applied) releasePunishment(key);
  return { attempted, result };
}

async function applyPunishment(client: Client, guild: Guild, rule: Rule, punishment: ActivePunishment, userId: string, reason: string, settings: AutomodSettings, nativeTimeoutApplied = false): Promise<PunishmentResult> {
  const member = await fetchMemberCached(guild, userId);
  if (member && isExemptMember(member, settings)) return { action: punishment, applied: false };
  const bot = guild.members.me;
  switch (punishment) {
    case "timeout": {
      if (!member) return { action: "timeout", applied: false };
      const existingUntil = member.communicationDisabledUntilTimestamp ?? 0;
      const nativeActive = nativeTimeoutApplied && existingUntil > Date.now();
      const canTimeout = member.moderatable && Boolean(bot?.permissions.has(PermissionFlagsBits.ModerateMembers));
      if (!nativeActive && !canTimeout) return { action: "timeout", applied: false };
      const recent = countRecentAutomodPunishments(guild.id, userId, Date.now() - DAY_MS);
      const duration = escalatedTimeoutMs(rule.timeoutSeconds, recent, rule.escalation, MAX_TIMEOUT_SECONDS * 1000);
      const desiredUntil = Date.now() + duration;
      let applied = nativeActive && (existingUntil >= desiredUntil - 1_000 || !canTimeout);
      if (applied) recordPunishmentOnceAndOffer(client, { guildId: guild.id, guildName: guild.name, userId, type: "timeout", reason });
      else applied = await punish(client, guild, userId, "timeout", reason, { member, timeoutMs: duration, dedupe: true });
      return { action: "timeout", applied };
    }
    case "warn": {
      const applied = await punish(client, guild, userId, "warn", reason, { dedupe: true });
      return { action: "warn", applied };
    }
    case "kick": {
      if (!member || !member.kickable || !bot?.permissions.has(PermissionFlagsBits.KickMembers)) return { action: "kick", applied: false };
      const applied = await punish(client, guild, userId, "kick", reason, { member, dedupe: true });
      return { action: "kick", applied };
    }
    case "ban": {
      if (!bot?.permissions.has(PermissionFlagsBits.BanMembers)) return { action: "ban", applied: false };
      if (member && !member.bannable) return { action: "ban", applied: false };
      const applied = await punish(client, guild, userId, "ban", reason, { member, dedupe: true });
      return { action: "ban", applied };
    }
    default:
      return assertNever(punishment);
  }
}

export function reportIncident(input: {
  guildId: string;
  engine: Rule["engine"];
  kind: string;
  userId: string;
  channelId: string | null;
  messageId: string | null;
  action: Punishment;
  ruleTitle: string;
  source: "native" | "bot";
  keyword?: string | null;
  content?: string | null;
  deleted?: number;
  failed?: boolean;
  countMetric: boolean;
}): void {
  recordAutomodEvent({
    guildId: input.guildId,
    engine: input.engine,
    ruleKind: input.kind,
    userId: input.userId,
    action: input.action,
    createdAt: Date.now(),
  });
  if (input.countMetric) addMetric(input.guildId, "moderation");
  const lang = guildLang(input.guildId);
  emitLog({
    type: "automod",
    guildId: input.guildId,
    targetId: input.userId,
    actorId: "automod",
    channelId: input.channelId,
    messageId: input.messageId,
    content: input.content ?? null,
    automodRule: input.ruleTitle,
    automodSource: input.source === "native" ? "discord" : "bot",
    automodAction: input.action === "none" ? trFor(automodTr, lang)("noActions") : punishmentLabel(lang, input.action),
    automodKeyword: input.keyword ?? null,
    automodDeleted: input.deleted ?? null,
    automodFailed: input.failed ?? false,
    at: Date.now(),
  });
}
