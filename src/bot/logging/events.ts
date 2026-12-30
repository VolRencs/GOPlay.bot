import { AuditLogEvent, Events, type Client, type Guild, type GuildAuditLogsEntry, type GuildBasedChannel } from "discord.js";
import { setTimeout as sleep } from "node:timers/promises";
import { createKeyedLock } from "../../lib/cache.ts";
import { stmt } from "../../db/statements.ts";
import { withTransaction } from "../../db/database.ts";
import { detachEventMessage } from "../../lib/events/store.ts";
import { bumpSettingsVersion } from "../../lib/settings-cache.ts";
import { forgetMessage, messageContent, rememberMessage } from "../../db/message-cache.ts";
import { guard } from "../../lib/errors.ts";
import { logger } from "../../lib/logger.ts";
import { recordPunishmentAndOffer, recordPunishmentOnceAndOffer } from "../moderation/index.ts";
import { cancelEditLog, emitLog, hasBotAction, invalidateLogChannel, isBotAction, loggingCategoryEnabled, queueEditLog, trackLogTask } from "./index.ts";
import { count } from "../../lib/perf.ts";
import { addMetric } from "../metrics.ts";
import { sendMemberEvent } from "../welcome.ts";
import { cachedMemberRoles, memberRoleDiff, memberRoleIds, roleDiffFromAudit } from "../utils/members.ts";
import { normalizeReason } from "../../lib/format.ts";
import { on, runtime } from "../runtime/registry.ts";
import type { RoleSnapshot } from "../../contracts/logging.ts";

type Entry = GuildAuditLogsEntry<number>;
const CACHE_TTL = 30_000;
const cache = new Map<string, { entry: Entry; at: number }>();
const locks = createKeyedLock();
const leaveTimers = new Set<ReturnType<typeof setTimeout>>();

function key(guildId: string, type: number, targetId: string): string {
  return `${guildId}:${type}:${targetId}`;
}

function remember(entry: Entry, guild: Guild): void {
  if (!entry.targetId) return;
  cache.set(key(guild.id, entry.action, entry.targetId), { entry, at: Date.now() });
  while (cache.size > 500) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function registerAuditCache(client: Client): void {
  on(client, Events.GuildAuditLogEntryCreate, "AUDIT_CACHE", (entry, guild) => remember(entry, guild));
  runtime.timer("logging:audit", 60_000, "AUDIT:CACHE", () => {
    const cutoff = Date.now() - CACHE_TTL;
    for (const [cacheKey, value] of cache) if (value.at < cutoff) cache.delete(cacheKey);
  });
}

type AuditAcceptor = (entry: Entry) => boolean;

async function findAuditEntry(guild: Guild, type: number, targetId: string, retries = 1, accept?: AuditAcceptor, useCache = true): Promise<Entry | undefined> {
  const cacheKey = key(guild.id, type, targetId);
  const cached = cache.get(cacheKey);
  if (useCache && cached && Date.now() - cached.at <= CACHE_TTL && (!accept || accept(cached.entry))) return cached.entry;
  return locks(`audit:${guild.id}`, async () => {
    const fresh = cache.get(cacheKey);
    if (useCache && fresh && Date.now() - fresh.at <= CACHE_TTL && (!accept || accept(fresh.entry))) return fresh.entry;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const logs = await guild.fetchAuditLogs({ type: type as AuditLogEvent, limit: 5 });
        const entry = logs.entries.find(value => value.targetId === targetId && Date.now() - value.createdTimestamp < 20_000 && (!accept || accept(value)));
        if (entry) {
          remember(entry, guild);
          return entry;
        }
      } catch (error) {
        logger.warn("[AUDIT] Не удалось получить журнал аудита", guild.id, error);
        return undefined;
      }
      if (attempt < retries) await sleep(500);
    }
    return undefined;
  });
}

let registered = false;

type AuditChangeEntry = {
  createdTimestamp: number;
  changes: readonly { key: string; old?: unknown; new?: unknown }[];
  executorId?: string | null;
  reason?: string | null;
  extra?: unknown;
};

function freshAudit(observedAt: number, maxAgeMs = 10_000): (entry: AuditChangeEntry) => boolean {
  return entry => entry.createdTimestamp >= observedAt - maxAgeMs;
}

function messageDeleteAcceptor(observedAt: number, channelId: string): (entry: AuditChangeEntry) => boolean {
  return entry => {
    if (entry.createdTimestamp < observedAt - 10_000) return false;
    const extra = entry.extra as { channel?: { id?: string } } | null | undefined;
    return extra?.channel?.id === channelId;
  };
}

function roleChangeAcceptor(guildId: string, added: readonly string[], removed: readonly string[], observedAt = Date.now()): (entry: AuditChangeEntry) => boolean {
  const addedSet = new Set(added);
  const removedSet = new Set(removed);
  return entry => {
    if (entry.createdTimestamp < observedAt - 2_000) return false;
    const diff = roleDiffFromAudit(entry.changes, guildId);
    return diff.added.some(id => addedSet.has(id)) || diff.removed.some(id => removedSet.has(id));
  };
}

function freshRoleEntry(observedAt: number): (entry: AuditChangeEntry) => boolean {
  return entry => entry.createdTimestamp >= observedAt - 5_000 && entry.changes.some(change => change.key === "$add" || change.key === "$remove");
}

function roleSnapshots(ids: readonly string[]): RoleSnapshot[] {
  return ids.map(id => ({ id }));
}

function memberRoles(member: { roles: { cache: Map<string, { name: string }> } }): RoleSnapshot[] {
  return memberRoleIds(member.roles.cache);
}

function avatarOf(user: { displayAvatarURL(options?: { size?: number }): string }): string {
  return user.displayAvatarURL({ size: 64 });
}

function auditActor(entry: { executorId?: string | null } | undefined): string | null {
  return entry?.executorId ?? null;
}

function cleanupDeletedMessage(guildId: string, channelId: string, messageId: string): string | null {
  const panels = Number(stmt.panelDelete.run(guildId, channelId, messageId).changes);
  const embeds = Number(stmt.embedDetach.run(Date.now(), guildId, channelId, messageId).changes);
  const sendings = Number(stmt.sendingDeleteByMessage.run(guildId, channelId, messageId).changes);
  detachEventMessage(messageId);
  if (panels || embeds || sendings) bumpSettingsVersion(guildId);
  return forgetMessage(messageId);
}

function cleanupDeletedChannel(guildId: string, channelId: string): void {
  withTransaction(() => {
    const panels = Number(stmt.panelDeleteByChannel.run(guildId, channelId).changes);
    const embeds = Number(stmt.embedDetachByChannel.run(Date.now(), guildId, channelId).changes);
    const sendings = Number(stmt.sendingDeleteByChannel.run(guildId, channelId).changes);
    const events = Number(stmt.eventCancelByChannel.run(Date.now(), Date.now(), guildId, channelId).changes);
    if (panels || embeds || sendings || events) bumpSettingsVersion(guildId);
  });
}

export function registerLoggingEvents(client: Client): void {
  if (registered) return;
  registered = true;
  registerAuditCache(client);

  const recentBans = new Map<string, number>();
  const sweepRecentBans = () => {
    const now = Date.now();
    for (const [key, at] of recentBans) if (now - at > 5 * 60_000) recentBans.delete(key);
  };

  on(client, Events.GuildMemberRemove, "MEMBER_LEAVE", member => {
    count("events.member_leave");
    if (member.user.bot) return;
    addMetric(member.guild.id, "leaves");
    const guild = member.guild;
    const userId = member.id;
    const observedAt = Date.now();
    const banKey = `${guild.id}:${userId}`;
    const kickedByBot = isBotAction(guild.id, "member_kick", userId);
    if (!kickedByBot && !recentBans.has(banKey)) {
      guard("GOODBYE", () => sendMemberEvent(member, "goodbye"));
    }
    if (kickedByBot) return;
    if (recentBans.delete(banKey)) return;
    trackLogTask(new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        leaveTimers.delete(timer);
        void findAuditEntry(guild, AuditLogEvent.MemberKick, userId, 1, freshAudit(observedAt, 20_000)).then(entry => {
          if (entry) {
            emitLog({ type: "member_kick", guildId: guild.id, targetId: userId, targetName: member.user.username, targetAvatar: avatarOf(member.user), actorId: auditActor(entry), reason: entry.reason ?? null, at: Date.now() });
            return;
          }
          if (recentBans.has(banKey) || hasBotAction(guild.id, "member_ban", userId)) return;
          emitLog({ type: "member_leave", guildId: guild.id, targetId: userId, targetName: member.user.username, targetAvatar: avatarOf(member.user), joinedAt: member.joinedTimestamp, roles: memberRoles(member), at: Date.now() });
        }).catch(error => logger.warn("[LOG] Не удалось обработать уход участника", guild.id, userId, error)).finally(resolve);
      }, 1_200);
      leaveTimers.add(timer);
      timer.unref();
    }));
  });

  on(client, Events.GuildMemberUpdate, "MEMBER_UPDATE", async (oldMember, newMember) => {
    const observedAt = Date.now();
    const fullNew = newMember.partial ? await newMember.fetch().catch(() => null) : newMember;
    if (!fullNew) return;
    const guild = fullNew.guild;
    const oldRoles = cachedMemberRoles(oldMember);

    const logRoles = (added: readonly string[], removed: readonly string[], entry: AuditChangeEntry | undefined) => {
      emitLog({ type: "member_roles", guildId: guild.id, targetId: fullNew.id, targetName: fullNew.user.username, targetAvatar: avatarOf(fullNew.user), actorId: auditActor(entry), rolesAdded: roleSnapshots(added), rolesRemoved: roleSnapshots(removed), at: Date.now() });
    };

    if (loggingCategoryEnabled(guild.id, "member_roles")) {
      if (oldRoles) {
        const { added, removed } = memberRoleDiff(oldRoles, fullNew.roles.cache.keys(), guild.id);
        if (added.length || removed.length) {
          void findAuditEntry(guild, AuditLogEvent.MemberRoleUpdate, fullNew.id, 1, roleChangeAcceptor(guild.id, added, removed, observedAt))
            .then(entry => logRoles(added, removed, entry))
            .catch(error => logger.warn("[LOG] Не удалось обработать изменение ролей", guild.id, fullNew.id, error));
        }
      } else {
        // Участника не было в кэше: старое состояние ролей неизвестно, берём точный diff из журнала аудита.
        void findAuditEntry(guild, AuditLogEvent.MemberRoleUpdate, fullNew.id, 2, freshRoleEntry(observedAt), false).then(entry => {
          if (!entry) return;
          const { added, removed } = roleDiffFromAudit(entry.changes, guild.id);
          if (added.length || removed.length) logRoles(added, removed, entry);
        }).catch(error => logger.warn("[LOG] Не удалось восстановить изменение ролей", guild.id, fullNew.id, error));
      }
    }

    const timeoutExpiresAt = fullNew.communicationDisabledUntilTimestamp;
    const timeoutAcceptor = (entry: AuditChangeEntry) => entry.createdTimestamp >= observedAt - 2_000 && entry.changes.some(change => {
      if (change.key !== "communication_disabled_until") return false;
      if (!timeoutExpiresAt) return change.new == null;
      if (typeof change.new !== "string") return false;
      const auditExpiresAt = Date.parse(change.new);
      return Number.isFinite(auditExpiresAt) && Math.abs(auditExpiresAt - timeoutExpiresAt) < 1_000;
    });
    const logTimeout = (entry: AuditChangeEntry | undefined) => {
      emitLog({ type: "member_timeout", guildId: guild.id, targetId: fullNew.id, targetName: fullNew.user.username, targetAvatar: avatarOf(fullNew.user), actorId: auditActor(entry), reason: entry?.reason ?? null, timeoutSeconds: timeoutExpiresAt ? Math.max(1, Math.round((timeoutExpiresAt - Date.now()) / 1000)) : 0, expiresAt: timeoutExpiresAt, at: Date.now() });
      if (timeoutExpiresAt) recordPunishmentOnceAndOffer(client, { guildId: guild.id, guildName: guild.name, userId: fullNew.id, type: "timeout", reason: normalizeReason(entry?.reason) });
    };

    if (oldRoles) {
      if ((oldMember?.communicationDisabledUntilTimestamp ?? null) !== timeoutExpiresAt && !isBotAction(guild.id, "member_timeout", fullNew.id)) {
        void findAuditEntry(guild, AuditLogEvent.MemberUpdate, fullNew.id, 1, timeoutAcceptor)
          .then(logTimeout)
          .catch(error => logger.warn("[LOG] Не удалось обработать тайм-аут", guild.id, fullNew.id, error));
      }
    } else {
      // Старое значение тайм-аута неизвестно: логируем только подтверждённое журналом аудита изменение.
      void findAuditEntry(guild, AuditLogEvent.MemberUpdate, fullNew.id, 2, timeoutAcceptor).then(entry => {
        if (!entry || isBotAction(guild.id, "member_timeout", fullNew.id)) return;
        logTimeout(entry);
      }).catch(error => logger.warn("[LOG] Не удалось обработать тайм-аут", guild.id, fullNew.id, error));
    }
  });

  on(client, Events.MessageUpdate, "MESSAGE_UPDATE", (oldMessage, newMessage) => {
    count("events.message_edit");
    if (!newMessage.guild || !newMessage.author || newMessage.author.bot) return;
    const logEdit = loggingCategoryEnabled(newMessage.guild.id, "message_edit");
    if (!logEdit && !loggingCategoryEnabled(newMessage.guild.id, "message_delete")) return;
    const after = newMessage.content ?? "";
    const before = messageContent(newMessage.id) ?? (oldMessage.partial ? "" : oldMessage.content);
    if (before === after) return;
    rememberMessage(newMessage.id, newMessage.guild.id, after);
    if (logEdit) queueEditLog({ guildId: newMessage.guild.id, authorId: newMessage.author.id, authorName: newMessage.author.username, authorAvatar: avatarOf(newMessage.author), channelId: newMessage.channelId, messageId: newMessage.id, before, after });
  });

  on(client, Events.MessageDelete, "MESSAGE_DELETE", async message => {
    count("events.message_delete");
    if (!message.guild) return;
    const guild = message.guild;
    const observedAt = Date.now();
    cancelEditLog(guild.id, message.channelId, message.id);
    const cachedContent = withTransaction(() => cleanupDeletedMessage(guild.id, message.channelId, message.id));
    if (isBotAction(guild.id, "message_delete", message.id)) return;
    if (!loggingCategoryEnabled(guild.id, "message_delete")) return;
    if (message.author?.bot) return;
    const authorId = message.author?.id ?? null;
    const entry = authorId ? await findAuditEntry(guild, AuditLogEvent.MessageDelete, authorId, 0, messageDeleteAcceptor(observedAt, message.channelId)) : undefined;
    emitLog({
      type: "message_delete",
      guildId: guild.id,
      targetId: authorId,
      targetName: message.author?.username ?? null,
      targetAvatar: message.author ? avatarOf(message.author) : null,
      actorId: auditActor(entry),
      channelId: message.channelId,
      messageId: message.id,
      content: cachedContent ?? message.content ?? "",
      attachments: [...message.attachments.values()].map(file => ({ name: file.name, url: file.url })),
      at: Date.now(),
    });
  });

  on(client, Events.MessageBulkDelete, "MESSAGE_BULK_DELETE", async (messages, channel) => {
    count("events.message_bulk_delete");
    const guild = channel.guild;
    const observedAt = Date.now();
    withTransaction(() => {
      for (const message of messages.values()) {
        cancelEditLog(guild.id, message.channelId, message.id);
        cleanupDeletedMessage(guild.id, message.channelId, message.id);
      }
    });
    if (!loggingCategoryEnabled(guild.id, "message_purge")) return;
    const deleted = [...messages.values()].filter(message => !message.author?.bot).length;
    if (!deleted) return;
    const entry = await findAuditEntry(guild, AuditLogEvent.MessageBulkDelete, channel.id, 1, freshAudit(observedAt));
    if (entry?.executorId && client.user && entry.executorId === client.user.id) return;
    emitLog({
      type: "message_purge",
      guildId: guild.id,
      targetIsChannel: true,
      targetId: channel.id,
      channelId: channel.id,
      channelName: channel.name,
      actorId: auditActor(entry),
      count: deleted,
      at: Date.now(),
    });
  });

  on(client, Events.GuildBanAdd, "GUILD_BAN_ADD", ban => {
    const observedAt = Date.now();
    recentBans.set(`${ban.guild.id}:${ban.user.id}`, observedAt);
    if (isBotAction(ban.guild.id, "member_ban", ban.user.id)) return;
    void findAuditEntry(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id, 1, freshAudit(observedAt)).then(entry => {
      emitLog({ type: "member_ban", guildId: ban.guild.id, targetId: ban.user.id, targetName: ban.user.username, targetAvatar: avatarOf(ban.user), actorId: auditActor(entry), reason: entry?.reason ?? ban.reason ?? null, at: Date.now() });
      recordPunishmentAndOffer(client, { guildId: ban.guild.id, guildName: ban.guild.name, userId: ban.user.id, type: "ban", reason: normalizeReason(entry?.reason ?? ban.reason) });
    }).catch(error => logger.warn("[LOG] Не удалось обработать бан", ban.guild.id, ban.user.id, error));
  });

  on(client, Events.GuildBanRemove, "GUILD_BAN_REMOVE", ban => {
    const observedAt = Date.now();
    recentBans.delete(`${ban.guild.id}:${ban.user.id}`);
    if (!loggingCategoryEnabled(ban.guild.id, "member_unban")) return;
    void findAuditEntry(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id, 1, freshAudit(observedAt)).then(entry => {
      emitLog({ type: "member_unban", guildId: ban.guild.id, targetId: ban.user.id, targetName: ban.user.username, targetAvatar: avatarOf(ban.user), actorId: auditActor(entry), reason: entry?.reason ?? null, at: Date.now() });
    }).catch(error => logger.warn("[LOG] Не удалось обработать разбан", ban.guild.id, ban.user.id, error));
  });

  async function logChannelEvent(channel: GuildBasedChannel, type: AuditLogEvent, logType: "channel_create" | "channel_delete") {
    if (!loggingCategoryEnabled(channel.guild.id, logType)) return;
    const entry = await findAuditEntry(channel.guild, type, channel.id, 1, freshAudit(Date.now()));
    emitLog({ type: logType, guildId: channel.guild.id, targetId: channel.id, targetIsChannel: true, channelId: channel.id, channelName: channel.name, actorId: auditActor(entry), at: Date.now() });
  }

  on(client, Events.ChannelCreate, "CHANNEL_CREATE_LOG", async channel => {
    if (!("guild" in channel)) return;
    await logChannelEvent(channel, AuditLogEvent.ChannelCreate, "channel_create");
  });
  on(client, Events.ChannelDelete, "CHANNEL_DELETE_LOG", async channel => {
    if (!("guild" in channel)) return;
    invalidateLogChannel(channel.id);
    cleanupDeletedChannel(channel.guild.id, channel.id);
    await logChannelEvent(channel, AuditLogEvent.ChannelDelete, "channel_delete");
  });

  runtime.timer("logging:bans", 60_000, "LOG:BANS", sweepRecentBans);
}

export function stopLoggingEvents(): void {
  for (const timer of leaveTimers) clearTimeout(timer);
  leaveTimers.clear();
}
