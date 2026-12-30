import { aliveGuildIds, isForeignKeyError, stmt } from "../db/statements.ts";
import { pruneAutomodEvents } from "../lib/automod/repository.ts";
import { logger } from "../lib/logger.ts";
import { withTransaction } from "../db/database.ts";
import { time } from "../lib/perf.ts";
import { createCleanupGate, pruneOldEvents } from "../lib/server-cleanup.ts";
import { isoDay, isoDayOf } from "../lib/format.ts";
import { DAY_MS } from "../lib/constants.ts";
import { runtime } from "./runtime/registry.ts";

type MetricKey = "joins" | "leaves" | "messages" | "moderation";
type CounterMetric = Exclude<MetricKey, "messages">;
type Counts = Record<MetricKey, number>;

const pending = new Map<string, Map<string, Counts>>();
const cleanupGate = createCleanupGate(new Set(["stats"]));
const channelCounts = new Map<string, Map<string, number>>();
const userCounts = new Map<string, Map<string, number>>();
type HourlyCounts = { messages: number; joins: number; leaves: number };
const hourlyCounts = new Map<string, Map<number, HourlyCounts>>();

let flushStarted = false;
let stopped = false;
const FLUSH_INTERVAL = 5_000;
const RETENTION_DAYS = 31;
const CLEANUP_INTERVAL = 10 * 60_000;
const MAP_CAP = 5_000;

function capMap<K, V>(map: Map<K, V>): void {
  while (map.size > MAP_CAP) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function countsFor(guildId: string, day: string): Counts {
  return pending.getOrInsertComputed(guildId, () => new Map()).getOrInsertComputed(day, () => ({ joins: 0, leaves: 0, messages: 0, moderation: 0 }));
}

function ensureTimer() {
  if (stopped || flushStarted) return;
  flushStarted = true;
  runtime.timer("metrics:flush", FLUSH_INTERVAL, "METRICS:FLUSH", flushMetrics);
}

export function addMetric(guildId: string, metric: CounterMetric) {
  const date = new Date();
  const day = isoDayOf(date);
  countsFor(guildId, day)[metric] += 1;
  if (metric === "joins" || metric === "leaves") {
    const hours = hourlyCounts.getOrInsertComputed(`${guildId}:${day}`, () => new Map<number, HourlyCounts>());
    hours.getOrInsertComputed(date.getUTCHours(), () => ({ messages: 0, joins: 0, leaves: 0 }))[metric] += 1;
  }
  ensureTimer();
}

export function addMessage(guildId: string, channelId: string, userId: string, at = Date.now()) {
  const date = new Date(at);
  const day = isoDayOf(date);
  const hour = date.getUTCHours();
  const key = `${guildId}:${day}`;
  countsFor(guildId, day).messages += 1;
  const channels = channelCounts.getOrInsertComputed(key, () => new Map<string, number>());
  channels.set(channelId, (channels.get(channelId) ?? 0) + 1);
  capMap(channels);
  const byUser = userCounts.getOrInsertComputed(key, () => new Map<string, number>());
  byUser.set(userId, (byUser.get(userId) ?? 0) + 1);
  capMap(byUser);
  const hours = hourlyCounts.getOrInsertComputed(key, () => new Map<number, HourlyCounts>());
  hours.getOrInsertComputed(hour, () => ({ messages: 0, joins: 0, leaves: 0 })).messages += 1;
  capMap(hours);
  ensureTimer();
}

let flushFailures = 0;
const MODERATION_RETENTION_DAYS = 90;
function noteFlushFailure(error: unknown, started: number): void {
  flushFailures = logger.warnEvery(flushFailures, 60, "Не удалось записать метрики — окно будет отправлено повторно", error);
  time("db.metrics_flush", performance.now() - started);
}

type FlushRow = { guildId: string; day: string; key: string; counts: Counts };

export function flushMetrics() {
  if (!pending.size) return;
  const started = performance.now();
  const rows: FlushRow[] = [];
  for (const [guildId, days] of pending) for (const [day, counts] of days) {
    rows.push({ guildId, day, key: `${guildId}:${day}`, counts });
  }
  try {
    commitWindow(rows);
  } catch (error) {
    if (!isForeignKeyError(error)) { noteFlushFailure(error, started); return; }
    logger.warn("Метрики содержали данные стёртой гильдии — ключи выкинуты, повторяю флеш");
    let alive: Set<string>;
    try { alive = evictDeadGuildKeys(); }
    catch (lookupError) { noteFlushFailure(lookupError, started); return; }
    for (let i = rows.length - 1; i >= 0; i--) if (!alive.has(rows[i]!.guildId)) rows.splice(i, 1);
    try { commitWindow(rows); } catch (retryError) { noteFlushFailure(retryError, started); return; }
  }
  flushFailures = 0;
  pending.clear();
  channelCounts.clear();
  userCounts.clear();
  hourlyCounts.clear();
  time("db.metrics_flush", performance.now() - started);
}

function commitWindow(rows: FlushRow[]): void {
  cleanupGate.begin();
  withTransaction(() => {
    for (const row of rows) {
      if (cleanupGate.check(row.guildId)) continue;
      stmt.metric.run({ guild_id: row.guildId, day: row.day, joins: row.counts.joins, leaves: row.counts.leaves, messages: row.counts.messages, moderation: row.counts.moderation });
      const channels = channelCounts.get(row.key);
      if (channels) for (const [channelId, messages] of channels) stmt.channelMetric.run({ guild_id: row.guildId, day: row.day, channel_id: channelId, messages });
      const byUser = userCounts.get(row.key);
      if (byUser) for (const [userId, messages] of byUser) stmt.userMetric.run({ guild_id: row.guildId, day: row.day, user_id: userId, messages });
      const hours = hourlyCounts.get(row.key);
      if (hours) for (const [hour, hourly] of hours) stmt.hourlyMetric.run({ guild_id: row.guildId, day: row.day, hour, messages: hourly.messages, joins: hourly.joins, leaves: hourly.leaves });
    }
  });
  cleanupGate.commit();
}

const guildIdOfKey = (key: string): string => key.slice(0, key.indexOf(":"));

function evictDeadGuildKeys(): Set<string> {
  const alive = aliveGuildIds();
  for (const guildId of [...pending.keys()]) if (!alive.has(guildId)) pending.delete(guildId);
  for (const map of [channelCounts, userCounts, hourlyCounts]) {
    for (const key of [...map.keys()]) if (!alive.has(guildIdOfKey(key))) map.delete(key);
  }
  return alive;
}

export function registerMetrics(): void {
  runtime.timer("metrics:cleanup", CLEANUP_INTERVAL, "METRICS:CLEANUP", () => {
    try {
      const cutoff = isoDay(Date.now() - RETENTION_DAYS * DAY_MS);
      withTransaction(() => {
        for (const cleanup of [stmt.cleanupChannelStats, stmt.cleanupUserStats, stmt.cleanupHourlyStats, stmt.cleanupDailyStats]) cleanup.run(cutoff);
        stmt.moderationPrune.run(Date.now() - MODERATION_RETENTION_DAYS * DAY_MS);
        pruneAutomodEvents(Date.now() - 30 * DAY_MS);
        pruneOldEvents();
      });
    } catch (error) {
      logger.warn("Очистка статистики не удалась", error);
    }
  });
}

export function stopMetrics(): void {
  stopped = true;
  flushStarted = false;
  runtime.clearTimer("metrics:flush");
  runtime.clearTimer("metrics:cleanup");
}
