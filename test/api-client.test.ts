import assert from "node:assert/strict";
import { test } from "node:test";

const { apiGet } = await import("../src/components/dashboard/api.ts");

test("apiGet возвращает данные при успешном ответе", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ value: 42 }), { status: 200 }));
  assert.deepEqual(await apiGet<{ value: number }>("/ok"), { ok: true, data: { value: 42 } });
});

test("apiGet отдаёт серверную ошибку, а не пустой fallback", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ error: "Нет доступа" }), { status: 403 }));
  const result = await apiGet("/forbidden");
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "Нет доступа");
});

test("apiGet обрабатывает битый JSON и сетевую ошибку", async t => {
  let offline = false;
  t.mock.method(globalThis, "fetch", async () => {
    if (offline) throw new Error("offline");
    return new Response("not-json", { status: 200 });
  });
  const broken = await apiGet("/broken");
  assert.equal(broken.ok, false);
  if (!broken.ok) assert.match(broken.error, /некорректный ответ/i);

  offline = true;
  const result = await apiGet("/offline");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /Нет соединения/i);
});

test("apiGet использует текст ошибки по умолчанию, если сервер не вернул JSON", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response("oops", { status: 500 }));
  const result = await apiGet("/server-error");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /Не удалось загрузить данные/i);
});
