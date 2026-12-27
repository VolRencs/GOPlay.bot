import { guildSettingsVersion } from "./settings-version.ts";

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
export function createVersionedCache<K, V>({ load, guildOf }: VersionedCacheOptions<K, V>) {
  const entries = new Map<K, Entry<V>>();
  return {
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
}

export function createGuildSettingsCache<V>(load: (guildId: string) => V) {
  return createVersionedCache<string, V>({ load, guildOf: guildId => guildId });
}
