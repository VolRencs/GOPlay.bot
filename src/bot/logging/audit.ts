import { Events, type AuditLogEvent, type Client, type Guild, type GuildAuditLogsEntry } from "discord.js";
import { setTimeout as sleep } from "node:timers/promises";
import { createKeyedLock } from "../../lib/cache.ts";
import { logger } from "../../lib/logger.ts";

type Entry = GuildAuditLogsEntry<number>;
const CACHE_TTL = 30_000;
const cache = new Map<string, { entry: Entry; at: number }>();
const locks = createKeyedLock();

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

export function registerAuditCache(client: Client): void {
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => remember(entry, guild));
  setInterval(() => {
    const cutoff = Date.now() - CACHE_TTL;
    for (const [cacheKey, value] of cache) if (value.at < cutoff) cache.delete(cacheKey);
  }, 60_000).unref();
}

export async function findAuditEntry(guild: Guild, type: number, targetId: string, retries = 1): Promise<Entry | undefined> {
  const cached = cache.get(key(guild.id, type, targetId));
  if (cached && Date.now() - cached.at <= CACHE_TTL) return cached.entry;
  return locks(`audit:${guild.id}`, async () => {
    const fresh = cache.get(key(guild.id, type, targetId));
    if (fresh && Date.now() - fresh.at <= CACHE_TTL) return fresh.entry;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const logs = await guild.fetchAuditLogs({ type: type as AuditLogEvent, limit: 5 });
        const entry = logs.entries.find(value => value.targetId === targetId && Date.now() - value.createdTimestamp < 20_000);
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
