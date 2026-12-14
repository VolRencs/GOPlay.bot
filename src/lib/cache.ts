type Entry<V> = { value: V; expiresAt: number };

/** Runs at most `limit` async callbacks at once; queued callers wait for a free slot. */
export function createLimiter(limit: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>(resolve => queue.push(resolve));
    else active++;
    try {
      return await fn();
    } finally {
      active--;
      const next = queue.shift();
      if (next) { active++; next(); }
    }
  };
}

/** Serializes async work per key. A timeout stops waiting for a stuck predecessor. */
export function createKeyedLock(timeoutMs?: number) {
  const locks = new Map<string, Promise<void>>();
  return async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = locks.get(key) ?? Promise.resolve();
    const { promise, resolve } = Promise.withResolvers<void>();
    locks.set(key, promise);
    let timer: NodeJS.Timeout | undefined;
    try {
      if (timeoutMs === undefined) await previous;
      else {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Keyed lock timeout: ${key}`)), timeoutMs).unref();
        });
        await Promise.race([previous, timeout]);
      }
      return await fn();
    } finally {
      if (timer) clearTimeout(timer);
      resolve();
      if (locks.get(key) === promise) locks.delete(key);
    }
  };
}

function sweepEntries<V>(entries: Map<unknown, Entry<V>>, ttlMs: number, sweptAt: { value: number }) {
  const now = Date.now();
  if (now - sweptAt.value < ttlMs) return;
  sweptAt.value = now;
  for (const [key, entry] of entries) if (entry.expiresAt + ttlMs <= now) entries.delete(key);
}

export function ttlCacheAsync<K, V>(loader: (key: K) => Promise<V>, ttlMs: number, maxEntries = 1_000) {
  const entries = new Map<K, Entry<V>>();
  const pending = new Map<K, Promise<V>>();
  const generations = new Map<K, number>();
  const sweptAt = { value: 0 };
  const enforceLimit = () => {
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
    if (generations.size > maxEntries * 2) {
      for (const key of generations.keys()) if (!entries.has(key) && !pending.has(key)) generations.delete(key);
    }
  };
  return {
    get(key: K): Promise<V> {
      const hit = entries.get(key);
      if (hit && hit.expiresAt > Date.now()) {
        entries.delete(key);
        entries.set(key, hit);
        return Promise.resolve(hit.value);
      }
      let request = pending.get(key);
      if (!request) {
        const generation = generations.get(key) ?? 0;
        let created!: Promise<V>;
        created = loader(key).then(value => {
          if ((generations.get(key) ?? 0) === generation) {
            entries.set(key, { value, expiresAt: Date.now() + ttlMs });
            enforceLimit();
          }
          return value;
        }).catch(error => {
          if ((generations.get(key) ?? 0) === generation) entries.delete(key);
          throw error;
        }).finally(() => { if (pending.get(key) === created) pending.delete(key); });
        request = created;
        pending.set(key, request);
        sweepEntries(entries, ttlMs, sweptAt);
      }
      return request;
    },
    delete(key: K) {
      generations.set(key, (generations.get(key) ?? 0) + 1);
      entries.delete(key);
      pending.delete(key);
    },
  };
}
