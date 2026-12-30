import { EmbedBuilder, type Client, type SendableChannels } from "discord.js";
import { stmt } from "../../db/statements.ts";
import { logger } from "../../lib/logger.ts";
import { count } from "../../lib/perf.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { safeJson } from "../../lib/json.ts";
import { ttlCacheAsync } from "../../lib/cache.ts";
import { createGuildSettingsCache } from "../../lib/settings-cache.ts";
import { hasDiscordError, isMissingDiscordResource } from "../../lib/errors.ts";
import { guildLang } from "../../lib/i18n.ts";
import { isEmbedLimitError, renderLogEvent, takeLogBatch } from "../../lib/logging.ts";
import { type LogEvent, type LogType } from "../../contracts/logging.ts";
import { runtime } from "../runtime/registry.ts";

let client: Client | null = null;
export function initLogging(c: Client) {
  client = c;
  runtime.timer("logging:cleanup", 60_000, "LOG:CLEANUP", pruneLogState);
}

const settingsCache = createGuildSettingsCache<{ channelId: string | null; categories: Record<string, boolean> }>((guildId) => {
  count("db.settings_load");
  try {
    const setting = stmt.loggingSettings.get(guildId);
    return { channelId: setting?.channel_id ?? null, categories: safeJson<Record<string, boolean>>(setting?.categories_json, {}) };
  } catch (error) {
    logger.warn("[LOG] Не удалось прочитать настройки логирования", guildId, error);
    return { channelId: null, categories: {} };
  }
});


export function loggingCategoryEnabled(guildId: string, type: LogType): boolean {
  const settings = settingsCache.get(guildId);
  return Boolean(settings.channelId && settings.categories[type] !== false);
}

export function messageLoggingEnabled(guildId: string): boolean {
  const settings = settingsCache.get(guildId);
  return Boolean(settings.channelId && (settings.categories.message_delete !== false || settings.categories.message_edit !== false));
}

const queues = new Map<string, EmbedBuilder[]>();
const draining = new Set<string>();
const NEGATIVE_CACHE_TTL = 60_000;
const channelCache = ttlCacheAsync<string, SendableChannels | null>((channelId) => {
  if (!client) return Promise.resolve(null);
  return client.channels.fetch(channelId).then(channel => channel && "isTextBased" in channel && channel.isTextBased() ? channel as SendableChannels : null).catch((error) => {
    if (isMissingDiscordResource(error, "channel")) return null;
    if (hasDiscordError(error, { status: [401, 403] })) {
      logger.warn("[LOG] Нет доступа к каналу логов, записи будут отброшены до восстановления прав", channelId, error);
      return null;
    }
    logger.warn("[LOG] Канал недоступен (транзиентная ошибка, не кэшируем)", channelId, error);
    throw error;
  });
}, NEGATIVE_CACHE_TTL);

let resolveFailures = 0;
export async function resolveChannel(channelId: string, strict = false): Promise<SendableChannels | null> {
  if (!client) return null;
  try {
    const channel = await channelCache.get(channelId);
    resolveFailures = 0;
    return channel;
  } catch (error) {
    if (strict) throw error;
    resolveFailures = logger.warnEvery(resolveFailures, 20, "[LOG] Канал недоступен", channelId, error);
    return null;
  }
}

export function invalidateLogChannel(channelId: string): void {
  channelCache.delete(channelId);
}

const pendingTasks = new Set<Promise<unknown>>();

export function trackLogTask(task: Promise<unknown>): void {
  pendingTasks.add(task);
  void task.then(() => pendingTasks.delete(task), () => pendingTasks.delete(task));
}

const MAX_QUEUE = 1000;
const RETRY_DELAY = 30_000;
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const DEDUPE_TTL = 5_000;
const dedupeTypes = new Set<LogType>(["member_ban", "member_kick", "member_timeout", "message_delete", "message_purge", "automod"]);
const recentLogs = new Map<string, number>();

function isDuplicate(event: LogEvent): boolean {
  if (!dedupeTypes.has(event.type)) return false;
  const direction = event.type === "member_timeout" ? `:${event.expiresAt ?? 0}:${event.timeoutSeconds ?? 0}` : "";
  const details = event.type === "automod" ? `:${event.automodRule ?? ""}:${event.automodAction ?? ""}:${event.automodKeyword ?? ""}` : `:${event.count ?? ""}`;
  const key = `${event.type}:${event.guildId}:${event.targetId ?? ""}:${event.channelId ?? ""}:${event.messageId ?? ""}${direction}${details}`;
  const now = Date.now();
  const last = recentLogs.get(key);
  if (last !== undefined && now - last <= DEDUPE_TTL) return true;
  recentLogs.set(key, now);
  return false;
}

function enqueueLog(channelId: string, embed: EmbedBuilder, priority: boolean): void {
  const list = queues.getOrInsertComputed(channelId, () => []);
  if (list.length >= MAX_QUEUE) {
    list.splice(0, list.length - MAX_QUEUE + 1);
    count("logs.dropped");
    logger.error("[LOG] Очередь логов переполнена, старые записи отброшены.", channelId);
  }
  if (priority) list.unshift(embed);
  else list.push(embed);
  void drainChannel(channelId).catch(error => logger.error("[LOG] Ошибка отправки логов", channelId, error));
}

const EMBEDS_PER_MESSAGE = 10;
const MAX_EMBED_CHARS = 5900;

async function drainChannel(channelId: string): Promise<void> {
  if (draining.has(channelId)) return;
  draining.add(channelId);
  let requeued = false;
  let maxEmbeds = EMBEDS_PER_MESSAGE;
  let maxChars = MAX_EMBED_CHARS;
  try {
    while (true) {
      const queue = queues.get(channelId) ?? [];
      const batch = takeLogBatch(queue, maxEmbeds, maxChars);
      if (!batch.length) break;
      let sent = false;
      let permanent = false;
      let retrySmaller = false;
      let channel: SendableChannels | null = null;
      let resolveFailed = false;
      try {
        channel = await resolveChannel(channelId, true);
      } catch (error) {
        resolveFailed = true;
        logger.error("[LOG] Канал логов временно недоступен, пакет отложен.", channelId, batch.length, error);
      }
      if (!resolveFailed && !channel) {
        permanent = true;
        logger.error("[LOG] Канал логов недоступен, пакет отброшен.", channelId, batch.length);
      } else if (channel) {
        try {
          await channel.send({ embeds: batch, allowedMentions: { parse: [] } });
          count("logs.sent");
          sent = true;
        } catch (error) {
          if (isMissingDiscordResource(error, "channel") || isPermanentSendError(error)) {
            permanent = true;
            invalidateLogChannel(channelId);
            logger.error("[LOG] Канал логов недоступен или нет прав, пакет отброшен.", channelId, batch.length, error);
          } else if (isEmbedLimitError(error)) {
            if (batch.length > 1) {
              queues.getOrInsertComputed(channelId, () => []).unshift(...batch);
              maxEmbeds = Math.max(1, Math.floor(batch.length / 2));
              maxChars = Math.max(1, Math.floor(maxChars / 2));
              retrySmaller = true;
            } else {
              permanent = true;
              logger.error("[LOG] Discord отклонил embed, запись не отправлена.", channelId, error);
            }
          } else {
            logger.error("[LOG] Пакет логов не отправлен, повтор позже.", channelId, batch.length, error);
          }
        }
      }
      if (retrySmaller) continue;
      if (!sent && !permanent) {
        queues.getOrInsertComputed(channelId, () => []).unshift(...batch);
        requeued = true;
        break;
      }
      if (!sent && permanent) count("logs.dropped");
    }
  } finally {
    draining.delete(channelId);
  }
  const pending = queues.get(channelId);
  if (!pending?.length) {
    queues.delete(channelId);
    const timer = retryTimers.get(channelId);
    if (timer) { clearTimeout(timer); retryTimers.delete(channelId); }
    return;
  }
  if (requeued) {
    if (!retryTimers.has(channelId)) {
      const timer = setTimeout(() => { retryTimers.delete(channelId); void drainChannel(channelId).catch(error => logger.error("[LOG] Ошибка отправки логов", channelId, error)); }, RETRY_DELAY).unref();
      retryTimers.set(channelId, timer);
    }
  } else void drainChannel(channelId).catch(error => logger.error("[LOG] Ошибка отправки логов", channelId, error));
}

export function emitLog(event: LogEvent): void {
  const settings = settingsCache.get(event.guildId);
  if (!settings.channelId || settings.categories[event.type] === false) return;
  if (!client) return;
  const guild = client.guilds.cache.get(event.guildId);
  if (!guild) return;
  if (isDuplicate(event)) return;
  const embed = renderLogEvent(event, {
    lang: guildLang(event.guildId),
    guildName: guild.name,
    guildIcon: guild.iconURL({ size: 64 }),
  });
  enqueueLog(settings.channelId, embed, event.type === "automod" || event.type.startsWith("member_"));
}

const FLUSH_LOGS_TIMEOUT_MS = 5_000;
export async function flushLogs(): Promise<void> {
  const deadline = Date.now() + FLUSH_LOGS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (editLogs.size) flushEditLogs();
    for (const channelId of queues.keys()) void drainChannel(channelId).catch(error => logger.error("[LOG] Ошибка отправки логов при остановке", channelId, error));
    const pending = [...queues.values()].reduce((sum, list) => sum + list.length, 0);
    if (!pending && !draining.size && !editLogs.size && !pendingTasks.size) return;
    await sleep(100);
  }
  logger.warn("[LOG] Часть логов не успела отправиться при остановке");
}

const botActions = new Map<string, number>();
const BOT_ACTION_TTL = 15_000;

function pruneLogState(): void {
  const now = Date.now();
  for (const [key, at] of botActions) if (now - at > BOT_ACTION_TTL) botActions.delete(key);
  for (const [key, at] of recentLogs) if (now - at > DEDUPE_TTL) recentLogs.delete(key);
}
const botActionKey = (guildId: string, type: string, targetId: string) => `${guildId}:${type}:${targetId}`;
export function markBotAction(guildId: string, type: string, targetId: string) { botActions.set(botActionKey(guildId, type, targetId), Date.now()); }
export function clearBotAction(guildId: string, type: string, targetId: string) { botActions.delete(botActionKey(guildId, type, targetId)); }
export function isBotAction(guildId: string, type: string, targetId: string): boolean {
  const key = botActionKey(guildId, type, targetId);
  const at = botActions.get(key);
  if (at === undefined) return false;
  botActions.delete(key);
  return Date.now() - at <= BOT_ACTION_TTL;
}
export function hasBotAction(guildId: string, type: string, targetId: string): boolean {
  const at = botActions.get(botActionKey(guildId, type, targetId));
  return at !== undefined && Date.now() - at <= BOT_ACTION_TTL;
}

type EditLog = { guildId: string; authorId: string; channelId: string; messageId: string; before: string; after: string; authorName?: string | null; authorAvatar?: string | null };
type PendingEditLog = EditLog & { timer: ReturnType<typeof setTimeout> };
const editLogs = new Map<string, PendingEditLog>();
const EDIT_LOG_DELAY = 2_000;

function emitEditLog(edit: EditLog): void {
  emitLog({ type: "message_edit", guildId: edit.guildId, targetId: edit.authorId, targetName: edit.authorName ?? null, targetAvatar: edit.authorAvatar ?? null, channelId: edit.channelId, messageId: edit.messageId, before: edit.before, after: edit.after, at: Date.now() });
}

export function queueEditLog(edit: EditLog): void {
  const key = `${edit.guildId}:${edit.channelId}:${edit.messageId}`;
  const pending = editLogs.get(key);
  if (pending) clearTimeout(pending.timer);
  const before = pending?.before ?? edit.before;
  const timer = setTimeout(() => {
    editLogs.delete(key);
    emitEditLog({ ...edit, before });
  }, EDIT_LOG_DELAY).unref();
  editLogs.set(key, { ...edit, before, timer });
}

export function cancelEditLog(guildId: string, channelId: string, messageId: string): void {
  const key = `${guildId}:${channelId}:${messageId}`;
  const pending = editLogs.get(key);
  if (!pending) return;
  clearTimeout(pending.timer);
  editLogs.delete(key);
}

function flushEditLogs(): void {
  const pending = [...editLogs.values()];
  editLogs.clear();
  for (const edit of pending) {
    clearTimeout(edit.timer);
    emitEditLog(edit);
  }
}

function isPermanentSendError(error: unknown): boolean {
  return hasDiscordError(error, { status: 403, codes: [50013, 50001] });
}

/** Cancels retry/edit timers and flushes deferred edit logs; queues are still drained by flushLogs(). */
export function stopLogging(): void {
  for (const timer of retryTimers.values()) clearTimeout(timer);
  retryTimers.clear();
  flushEditLogs();
}
