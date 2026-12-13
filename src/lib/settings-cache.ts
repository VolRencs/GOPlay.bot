import { guildSettingsVersion } from "./settings-version.ts";

type VersionedCacheOptions<K, V> = {
  load: (key: K) => V;
  guildOf: (key: K) => string;
  ttlMs?: number;
  maxEntries?: number;
};

type Entry<V> = { value: V; version: number; expiresAt: number };

/**
 * Cache that invalidates as soon as the guild settings generation changes.
 * The TTL is only a safety net for writes that bypass bumpSettingsVersion.
 */
export function createVersionedCache<K, V>({ load, guildOf, ttlMs = 10_000, maxEntries = 1_000 }: VersionedCacheOptions<K, V>) {
  const entries = new Map<K, Entry<V>>();
  return {
    get(key: K): V {
      const version = guildSettingsVersion(guildOf(key));
      const hit = entries.get(key);
      if (hit && hit.version === version && hit.expiresAt > Date.now()) return hit.value;
      const value = load(key);
      entries.set(key, { value, version, expiresAt: Date.now() + ttlMs });
      while (entries.size > maxEntries) {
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

export function createGuildSettingsCache<V>(load: (guildId: string) => V, ttlMs = 10_000) {
  return createVersionedCache<string, V>({ load, guildOf: guildId => guildId, ttlMs });
}
