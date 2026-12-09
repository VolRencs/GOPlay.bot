import { ChannelType, PermissionFlagsBits, type Client, type Guild, type NewsChannel, type TextChannel, type ThreadChannel } from "discord.js";
import { MAX_TIMEOUT_SECONDS } from "../../lib/constants.ts";
import { PUNISHMENT_LABELS, type AutomodSettings, type Punishment, type Rule } from "../../lib/automod/rules.ts";
import { escalatedTimeoutMs } from "../../lib/automod/policy.ts";
import { countRecentAutomodPunishments, recordAutomodEvent } from "../../db/automod.ts";
import { addMetric } from "../metrics.ts";
import { clearBotAction, logAction, markBotAction } from "../logging/index.ts";
import { recordPunishmentOnceAndOffer } from "../moderation/index.ts";
import { guildLang, trFor } from "../../lib/i18n/bot.ts";
import { automodTr } from "../../lib/i18n/bot/automod.ts";
import { channelRef } from "../../lib/format.ts";
import { isExemptMember } from "./access.ts";

export type DeleteRef = { id: string; channelId: string };

export async function deleteMessages(guild: Guild, refs: readonly DeleteRef[]): Promise<number> {
  let deleted = 0;
  for (const [channelId, entries] of Map.groupBy(refs, ref => ref.channelId)) {
    const channel = guild.channels.cache.get(channelId);
    if (!channel) continue;
    if (channel.isThread()) {
      const thread = channel as ThreadChannel;
      for (const entry of entries) {
        const message = await thread.messages.fetch(entry.id).catch(() => null);
        if (message && await message.delete().then(() => true, () => false)) deleted++;
      }
      continue;
    }
    if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) continue;
    const text = channel as TextChannel | NewsChannel;
    const ids = [...new Set(entries.map(entry => entry.id))];
    for (let index = 0; index < ids.length; index += 100) {
      const removed = await text.bulkDelete(ids.slice(index, index + 100), true).catch(() => null);
      deleted += removed?.size ?? 0;
    }
  }
  return deleted;
}

export type PunishmentResult = { action: Punishment; punishmentId: number | null; applied: boolean };

export async function applyPunishment(client: Client, guild: Guild, rule: Rule, userId: string, reason: string, settings: AutomodSettings, nativeTimeoutApplied = false): Promise<PunishmentResult> {
  if (rule.punishment === "none") return { action: "none", punishmentId: null, applied: false };
  const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
  if (member && isExemptMember(member, settings)) return { action: rule.punishment, punishmentId: null, applied: false };
  const bot = guild.members.me;
  if (rule.punishment === "timeout") {
    if (!member) return { action: "timeout", punishmentId: null, applied: false };
    const existingUntil = member.communicationDisabledUntilTimestamp ?? 0;
    const nativeActive = nativeTimeoutApplied && existingUntil > Date.now();
    const canTimeout = member.moderatable && Boolean(bot?.permissions.has(PermissionFlagsBits.ModerateMembers));
    if (!nativeActive && !canTimeout) return { action: "timeout", punishmentId: null, applied: false };
    markBotAction(guild.id, "member_timeout", userId);
    const recent = countRecentAutomodPunishments(guild.id, userId, Date.now() - 86_400_000);
    const duration = escalatedTimeoutMs(rule.timeoutSeconds, recent, rule.escalation, MAX_TIMEOUT_SECONDS * 1000);
    const desiredUntil = Date.now() + duration;
    const applied = nativeActive && (existingUntil >= desiredUntil - 1_000 || !canTimeout)
      ? true
      : await member.timeout(duration, reason).then(() => true, () => false);
    if (!applied) {
      clearBotAction(guild.id, "member_timeout", userId);
      return { action: "timeout", punishmentId: null, applied: false };
    }
    const record = recordPunishmentOnceAndOffer(client, { guildId: guild.id, guildName: guild.name, userId, type: "timeout", reason, moderatorId: "automod" });
    return { action: "timeout", punishmentId: record?.id ?? null, applied: true };
  }
  if (rule.punishment === "warn") {
    const record = recordPunishmentOnceAndOffer(client, { guildId: guild.id, guildName: guild.name, userId, type: "warn", reason, moderatorId: "automod" });
    return { action: "warn", punishmentId: record?.id ?? null, applied: record !== null };
  }
  if (rule.punishment === "kick") {
    if (!member || !member.kickable || !bot?.permissions.has(PermissionFlagsBits.KickMembers)) return { action: "kick", punishmentId: null, applied: false };
    markBotAction(guild.id, "member_kick", userId);
    const applied = await member.kick(reason).then(() => true, () => false);
    if (!applied) {
      clearBotAction(guild.id, "member_kick", userId);
      return { action: "kick", punishmentId: null, applied: false };
    }
    const record = recordPunishmentOnceAndOffer(client, { guildId: guild.id, guildName: guild.name, userId, type: "kick", reason, moderatorId: "automod" });
    return { action: "kick", punishmentId: record?.id ?? null, applied: true };
  }
  if (rule.punishment === "ban") {
    if (!bot?.permissions.has(PermissionFlagsBits.BanMembers)) return { action: "ban", punishmentId: null, applied: false };
    if (member && !member.bannable) return { action: "ban", punishmentId: null, applied: false };
    markBotAction(guild.id, "member_ban", userId);
    const applied = member
      ? await member.ban({ reason }).then(() => true, () => false)
      : await guild.bans.create(userId, { reason }).then(() => true, () => false);
    if (!applied) {
      clearBotAction(guild.id, "member_ban", userId);
      return { action: "ban", punishmentId: null, applied: false };
    }
    const record = recordPunishmentOnceAndOffer(client, { guildId: guild.id, guildName: guild.name, userId, type: "ban", reason, moderatorId: "automod" });
    return { action: "ban", punishmentId: record?.id ?? null, applied: true };
  }
  return { action: rule.punishment, punishmentId: null, applied: false };
}

export function recordIncident(input: { guildId: string; engine: Rule["engine"]; kind: string; userId: string; channelId: string | null; messageId: string | null; action: string; keyword?: string | null; detail?: string | null; countMetric: boolean }): void {
  recordAutomodEvent({
    guildId: input.guildId,
    engine: input.engine,
    ruleKind: input.kind,
    userId: input.userId,
    channelId: input.channelId,
    messageId: input.messageId,
    action: input.action,
    matchedKeyword: input.keyword ?? null,
    detail: input.detail ?? null,
    createdAt: Date.now(),
  });
  if (input.countMetric) addMetric(input.guildId, "moderation");
}

export function logIncident(input: { guildId: string; userId: string; ruleTitle: string; source: "native" | "bot"; action: Punishment; channelId: string | null; keyword?: string | null; content?: string | null; deleted?: number; failed?: boolean }): void {
  const lang = guildLang(input.guildId);
  const t = trFor(automodTr, lang);
  const lines = [
    t("ruleLine", { rule: input.ruleTitle }),
    t("sourceLine", { source: t(input.source === "native" ? "sourceNative" : "sourceBot") }),
    t("actionLine", { action: input.action === "none" ? t("noActions") : PUNISHMENT_LABELS[input.action][lang] }),
  ];
  if (input.channelId) lines.push(t("channelLine", { channel: channelRef(input.channelId) }));
  if (input.keyword) lines.push(t("keywordLine", { keyword: input.keyword.slice(0, 120) }));
  if (input.content) lines.push(t("contentLine", { content: input.content.replace(/```/g, "ˋˋˋ").slice(0, 300) }));
  if (input.deleted) lines.push(t("deletedLine", { n: String(input.deleted) }));
  if (input.failed) lines.push(t("failedLine"));
  logAction({ guildId: input.guildId, type: "automod", targetId: input.userId, moderatorId: "automod", details: lines.join("\n") });
}
