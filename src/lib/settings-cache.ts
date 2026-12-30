import { inTransaction } from "../db/database.ts";
import { stmt } from "../db/statements.ts";
import { logger } from "./logger.ts";

const REFRESH_INTERVAL_MS = 1_000;

let versions = new Map<string, number>();
let lastRefresh = 0;
let failures = 0;
// Guilds bumped in this process. The actual refresh happens on the next cache
// read, after the surrounding write transaction has committed or rolled back.
const pending = new Set<string>();

function refresh(force = false): void {
  const now = Date.now();
  if (!force && now - lastRefresh < REFRESH_INTERVAL_MS) return;
  lastRefresh = now;
  try {
    const next = new Map<string, number>();
    for (const row of stmt.settingsVersions.all()) next.set(row.guild_id, row.version);
    versions = next;
    failures = 0;
  } catch (error) {
    failures = logger.warnEvery(failures, 60, "[SETTINGS] Не удалось прочитать версии настроек", error);
  }
}

/** Guild-scoped settings generation, shared by both processes through SQLite. */
function guildSettingsVersion(guildId: string): number {
  // Do not read versions while a transaction is open: a refresh there would
  // cache uncommitted rows and survive a rollback.
  if (inTransaction()) return versions.get(guildId) ?? 0;
  if (pending.delete(guildId)) refresh(true);
  else refresh();
  return versions.get(guildId) ?? 0;
}

/** Must run inside the same transaction as the settings write. */
export function bumpSettingsVersion(guildId: string): void {
  stmt.settingsVersionBump.run(guildId, Date.now());
  versions.delete(guildId);
  pending.add(guildId);
}

const CACHE_TTL_MS = 10_000;
const MAX_ENTRIES = 1_000;

type VersionedCacheOptions<K, V> = {
  load: (key: K) => V;
  guildOf: (key: K) => string;
};

type Entry<V> = { value: V; version: number; expiresAt: number };

/**
 * Cache that invalidates as soon as the guild settings generation changes.
 * The TTL is only a safety net for writes that bypass bumpSettingsVersion.
 */
const cacheInvalidators = new Set<(guildId: string) => void>();

export function invalidateGuildCaches(guildId: string): void {
  for (const invalidate of cacheInvalidators) invalidate(guildId);
}

export function createVersionedCache<K, V>({ load, guildOf }: VersionedCacheOptions<K, V>) {
  const entries = new Map<K, Entry<V>>();
  const cache = {
    get(key: K): V {
      const version = guildSettingsVersion(guildOf(key));
      const hit = entries.get(key);
      const now = Date.now();
      if (hit && hit.version === version && hit.expiresAt > now) return hit.value;
      const value = load(key);
      entries.set(key, { value, version, expiresAt: now + CACHE_TTL_MS });
      while (entries.size > MAX_ENTRIES) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
      return value;
    },
    delete(key: K): void {
      entries.delete(key);
    },
    deleteGuild(guildId: string): void {
      for (const key of entries.keys()) if (guildOf(key) === guildId) entries.delete(key);
    },
  };
  cacheInvalidators.add(cache.deleteGuild);
  return cache;
}

export function createGuildSettingsCache<V>(load: (guildId: string) => V) {
  return createVersionedCache<string, V>({ load, guildOf: guildId => guildId });
}
