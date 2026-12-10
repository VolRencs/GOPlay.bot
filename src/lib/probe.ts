/** Caches a boolean probe and retries it after a failure cooldown. */
export function memoProbe(probe: () => Promise<boolean>): () => Promise<boolean> {
  const retryMs = 60_000;
  let cached: Promise<boolean> | null = null;
  let retryAt = 0;
  return () => {
    if (cached) return cached;
    if (Date.now() < retryAt) return Promise.resolve(false);
    const pending = probe();
    cached = pending;
    void pending.then(ok => {
      if (ok) return;
      cached = null;
      retryAt = Date.now() + retryMs;
    }, () => {
      cached = null;
      retryAt = Date.now() + retryMs;
    });
    return pending;
  };
}
