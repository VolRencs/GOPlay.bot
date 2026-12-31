type Entry<V> = { value: V; expiresAt: number };

type Limiter = {
  <T>(fn: () => Promise<T>): Promise<T>;
  acquire(): Promise<() => void>;
};

/** Deletes the oldest key from a non-empty Map. */
export function deleteOldest<K, V>(map: Map<K, V>): void {
  map.delete(map.keys().next().value!);
}

/** Trims insertion-ordered Map to at most `maxEntries` items. */
export function trimMap<K, V>(map: Map<K, V>, maxEntries: number): void {
  while (map.size > maxEntries) deleteOldest(map);
}

/** Runs at most `limit` async callbacks at once; queued callers wait for a free slot. */
export function createLimiter(limit: number): Limiter {
  let active = 0;
  const queue: (() => void)[] = [];
  const releaseSlot = () => {
    active--;
    const next = queue.shift();
    if (next) {
      active++;
      next();
    }
  };
  const acquire = async (): Promise<() => void> => {
    if (active >= limit) await new Promise<void>(resolve => queue.push(resolve));
    else active++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      releaseSlot();
    };
  };
  const withSlot = async <T>(fn: () => Promise<T>): Promise<T> => {
    const release = await acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  };
  return Object.assign(withSlot, { acquire });
}

/** Serializes async work per key. A timeout stops waiting without releasing the active owner. */
export function createKeyedLock(timeoutMs?: number) {
  type Waiter = { resolve: () => void; reject: (error: Error) => void; timer?: NodeJS.Timeout };
  type State = { locked: boolean; queue: Waiter[] };
  const states = new Map<string, State>();
  return async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    let state = states.get(key);
    if (!state) {
      state = { locked: false, queue: [] };
      states.set(key, state);
    }
    const current = state;
    if (current.locked) {
      await new Promise<void>((resolve, reject) => {
        const waiter: Waiter = { resolve, reject };
        if (timeoutMs !== undefined) {
          waiter.timer = setTimeout(() => {
            const index = current.queue.indexOf(waiter);
            if (index >= 0) current.queue.splice(index, 1);
            reject(new Error(`Keyed lock timeout: ${key}`));
          }, timeoutMs).unref();
        }
        current.queue.push(waiter);
      });
    } else {
      current.locked = true;
    }
    try {
      return await fn();
    } finally {
      const next = current.queue.shift();
      if (next) {
        if (next.timer) clearTimeout(next.timer);
        next.resolve();
      } else {
        current.locked = false;
        states.delete(key);
      }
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
    trimMap(entries, maxEntries);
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

/** Caches a boolean probe and retries it after a failure cooldown. */
export function memoProbe(probe: () => Promise<boolean>): () => Promise<boolean> {
  const retryMs = 60_000;
  let cached: Promise<boolean> | null = null;
  let retryAt = 0;
  const fail = (): boolean => {
    cached = null;
    retryAt = Date.now() + retryMs;
    return false;
  };
  return () => {
    if (cached) return cached;
    if (Date.now() < retryAt) return Promise.resolve(false);
    let raw: Promise<boolean>;
    try {
      raw = probe();
    } catch {
      fail();
      return Promise.resolve(false);
    }
    const pending = raw.then(ok => ok ? true : fail(), () => fail());
    cached = pending;
    return pending;
  };
}

const sharedKeyedLock = createKeyedLock();

/** One process-wide lock registry keyed by logical operation (e.g. guild write scope). */
export function withKeyLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return sharedKeyedLock(key, fn);
}
