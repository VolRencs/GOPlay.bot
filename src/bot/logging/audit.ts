import { Events, type AuditLogEvent, type Client, type Guild, type GuildAuditLogsEntry } from "discord.js";
import { setTimeout as sleep } from "node:timers/promises";
import { createKeyedLock } from "../../lib/cache.ts";
import { logger } from "../../lib/logger.ts";
import { on } from "../events.ts";
import { runtime } from "../runtime/registry.ts";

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
  on(client, Events.GuildAuditLogEntryCreate, "AUDIT_CACHE", (entry, guild) => remember(entry, guild));
  runtime.timer("logging:audit", 60_000, "AUDIT:CACHE", () => {
    const cutoff = Date.now() - CACHE_TTL;
    for (const [cacheKey, value] of cache) if (value.at < cutoff) cache.delete(cacheKey);
  });
}

type AuditAcceptor = (entry: Entry) => boolean;

export async function findAuditEntry(guild: Guild, type: number, targetId: string, retries = 1, accept?: AuditAcceptor): Promise<Entry | undefined> {
  const cacheKey = key(guild.id, type, targetId);
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at <= CACHE_TTL && (!accept || accept(cached.entry))) return cached.entry;
  return locks(`audit:${guild.id}`, async () => {
    const fresh = cache.get(cacheKey);
    if (fresh && Date.now() - fresh.at <= CACHE_TTL && (!accept || accept(fresh.entry))) return fresh.entry;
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
