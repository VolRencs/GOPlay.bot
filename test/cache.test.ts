import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";

const { ttlCacheAsync, createLimiter, createKeyedLock, deleteOldest, memoProbe, trimMap, withKeyLock } = await import("../src/lib/cache.ts");

test("ttlCacheAsync не отдаёт устаревшее значение при ошибке", async () => {
  let calls = 0;
  let fail = false;
  const cache = ttlCacheAsync(async () => {
    calls += 1;
    if (fail) throw new Error("upstream down");
    return "value";
  }, 20);

  assert.equal(await cache.get("key"), "value");
  assert.equal(calls, 1);
  await sleep(30);
  fail = true;
  await assert.rejects(() => cache.get("key"), /upstream down/);
  assert.equal(calls, 2);
  fail = false;
  assert.equal(await cache.get("key"), "value");
  assert.equal(calls, 3);
});

test("createLimiter держит лимит параллельных задач", async () => {
  const withSlot = createLimiter(2);
  let active = 0, peak = 0;
  const task = () => withSlot(async () => {
    active++;
    peak = Math.max(peak, active);
    await sleep(10);
    active--;
  });
  await Promise.all([task(), task(), task(), task()]);
  assert.equal(peak, 2);
  assert.equal(active, 0);
});

test("createKeyedLock по таймауту отклоняет ожидание, а не запускает конкурентную мутацию", async () => {
  const withLock = createKeyedLock(20);
  const release = Promise.withResolvers<void>();
  const first = withLock("k", async () => { await release.promise; return "first"; });
  await assert.rejects(() => withLock("k", async () => "second"), /timeout/i);
  release.resolve();
  assert.equal(await first, "first");
  assert.equal(await withLock("k", async () => "third"), "third");
});

test("createKeyedLock не снимает блокировку владельца после таймаута ожидающего", async () => {
  const withLock = createKeyedLock(25);
  const release = Promise.withResolvers<void>();
  let ownerFinished = false;
  const first = withLock("k", async () => { await release.promise; ownerFinished = true; return "first"; });
  await assert.rejects(() => withLock("k", async () => "second"), /timeout/i);
  const third = withLock("k", async () => { assert.equal(ownerFinished, true); return "third"; });
  release.resolve();
  assert.equal(await first, "first");
  assert.equal(await third, "third");
});

test("createKeyedLock сериализует только одинаковые ключи", async () => {
  const withLock = createKeyedLock();
  const events: string[] = [];
  const first = withLock("a", async () => { events.push("a1"); await sleep(10); events.push("a2"); });
  const second = withLock("a", async () => { events.push("a3"); });
  const other = withLock("b", async () => { events.push("b1"); });
  await Promise.all([first, second, other]);
  assert.ok(events.indexOf("a2") < events.indexOf("a3"), "второй захват ключа ждёт первый");
  assert.ok(events.indexOf("b1") < events.indexOf("a3"), "другой ключ не ждёт");
});

test("ttlCacheAsync ограничивает размер кеша", async () => {
  let calls = 0;
  const cache = ttlCacheAsync(async (key: string) => { calls += 1; return key; }, 60_000, 2);
  await cache.get("a");
  await cache.get("b");
  await cache.get("c");
  await cache.get("a");
  assert.equal(calls, 4, "самый старый ключ вытеснен");
});

test("ttlCacheAsync не кеширует результат loader-а после delete", async () => {
  let calls = 0;
  let resolveLoader: (value: string) => void = () => {};
  const cache = ttlCacheAsync(async () => {
    calls += 1;
    return new Promise<string>(resolve => { resolveLoader = resolve; });
  }, 1_000);

  const staleRequest = cache.get("key");
  cache.delete("key");
  resolveLoader("stale");
  assert.equal(await staleRequest, "stale");

  const freshRequest = cache.get("key");
  assert.equal(calls, 2);
  resolveLoader("fresh");
  assert.equal(await freshRequest, "fresh");
  assert.equal(await cache.get("key"), "fresh");
  assert.equal(calls, 2);
});

test("memoProbe превращает rejection и синхронный throw в false и ставит cooldown", async () => {
  let calls = 0;
  const rejecting = memoProbe(async () => { calls++; throw new Error("probe failed"); });
  assert.equal(await rejecting(), false);
  assert.equal(await rejecting(), false);
  assert.equal(calls, 1);
  const throwing = memoProbe(() => { throw new Error("spawn EINVAL"); });
  assert.equal(await throwing(), false);
});

test("withKeyLock сериализует операции по общему ключу", async () => {
  const order: string[] = [];
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const first = withKeyLock("g1:lock-test", async () => {
    order.push("first:start");
    await hold;
    order.push("first:end");
  });
  const second = withKeyLock("g1:lock-test", async () => { order.push("second"); });
  await sleep(5);
  assert.deepEqual(order, ["first:start"]);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ["first:start", "first:end", "second"]);
});

test("trimMap и deleteOldest сохраняют порядок вставки", () => {
  const map = new Map([["a", 1], ["b", 2], ["c", 3]]);
  trimMap(map, 2);
  assert.deepEqual([...map.keys()], ["b", "c"]);
  deleteOldest(map);
  assert.deepEqual([...map.keys()], ["c"]);
});
