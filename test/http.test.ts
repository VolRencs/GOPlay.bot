import assert from "node:assert/strict";
import { test } from "node:test";
import { useTempDb } from "./helpers.ts";

useTempDb("goplay-http-");
const { readFormDataJson, readFormDataJsonOrThrow, readJson, readJsonOrThrow, readJsonRecord, readJsonRecordOrThrow, MAX_JSON_BYTES } = await import("../src/lib/http.ts");
const { jsonError } = await import("../src/lib/json.ts");
const { apiGet } = await import("../src/components/dashboard/api.ts");
const { guardMutation, routeHandler, takeRateLimit } = await import("../src/lib/api-route.ts");
const { ApiError, json } = await import("../src/lib/json.ts");
const { adminRoute, guildRoute } = await import("../src/lib/guild-access.ts");
process.env.BETTER_AUTH_URL ??= "https://app.test";

const jsonRequest = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost/test", { method: "POST", body, headers: { "content-type": "application/json", ...headers } });

test("readJson читает тело и отклоняет битый JSON", async () => {
  assert.deepEqual(await readJson(jsonRequest('{"a":1}')), { a: 1 });
  assert.equal(await readJson(jsonRequest("{")), null);
  assert.equal(await readJson(new Request("http://localhost/test", { method: "POST" })), null);
});

test("readJson отклоняет тело больше лимита по Content-Length", async () => {
  const response = await readJson(jsonRequest("{}", { "content-length": String(MAX_JSON_BYTES + 1) }));
  assert.equal(response, null);
});

test("readJsonRecord не пропускает массивы", async () => {
  assert.deepEqual(await readJsonRecord(jsonRequest('{"a":1}')), { a: 1 });
  assert.equal(await readJsonRecord(jsonRequest("[1]")), null);
});

test("readFormDataJson читает JSON-ветку и multipart", async () => {
  assert.deepEqual(await readFormDataJson<{ a: number }>(jsonRequest('{"a":1}')), { form: null, data: { a: 1 } });

  const form = new FormData();
  form.set("data", JSON.stringify({ a: 2 }));
  const body = new Response(form);
  const buffer = await body.arrayBuffer();
  const request = new Request("http://localhost/test", {
    method: "POST",
    body: buffer,
    headers: {
      "content-type": body.headers.get("content-type")!,
      "content-length": String(buffer.byteLength),
    },
  });
  const parsed = await readFormDataJson<{ a: number }>(request);
  assert.equal(parsed?.data.a, 2);
  assert.ok(parsed?.form instanceof FormData);
});

test("jsonError отдаёт код, статус, no-store и дополнительные заголовки", async () => {
  const response = jsonError("Нет доступа", 403);
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { error: "Нет доступа", code: "forbidden" });
  const limited = jsonError("Слишком часто", 429, "rate_limited", { "retry-after": "60" });
  assert.equal(limited.headers.get("retry-after"), "60");
});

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

test("readJsonOrThrow / readJsonRecordOrThrow / readFormDataJsonOrThrow бросают ApiError", async () => {
  assert.deepEqual(await readJsonOrThrow(jsonRequest('{"a":1}')), { a: 1 });
  assert.deepEqual(await readJsonRecordOrThrow(jsonRequest('{"a":1}')), { a: 1 });
  assert.equal((await readFormDataJsonOrThrow<{ a: number }>(jsonRequest('{"a":1}'))).data.a, 1);
  for (const call of [
    () => readJsonOrThrow(jsonRequest("{")),
    () => readJsonRecordOrThrow(jsonRequest("[1]")),
    () => readFormDataJsonOrThrow(jsonRequest("{")),
  ]) {
    await assert.rejects(call, (error: unknown) => error instanceof Error && error.name === "ApiError" && (error as { status?: number }).status === 400);
  }
});

test("guardMutation: CSRF, Content-Type и лимит размера", () => {
  process.env.BETTER_AUTH_URL = "https://app.test";
  const mutation = (headers: Record<string, string>, body?: string) =>
    new Request("https://app.test/api/guilds/1/x", { method: "POST", ...(body !== undefined ? { body } : {}), headers });
  assert.equal(guardMutation(new Request("https://app.test/api", { method: "GET", headers: { origin: "https://evil.test" } })), null);

  const crossOrigin = guardMutation(mutation({ origin: "https://evil.test" }));
  assert.equal(crossOrigin?.status, 403);
  assert.equal(crossOrigin?.headers.get("cache-control"), "no-store");

  const wrongType = guardMutation(mutation({ origin: "https://app.test", "content-type": "text/plain", "content-length": "1" }, "x"));
  assert.equal(wrongType?.status, 415);

  const tooLarge = guardMutation(mutation({ origin: "https://app.test", "content-type": "application/json", "content-length": String(MAX_JSON_BYTES + 1) }));
  assert.equal(tooLarge?.status, 413);

  const badLength = guardMutation(mutation({ origin: "https://app.test", "content-type": "application/json", "content-length": "-5" }));
  assert.equal(badLength?.status, 400);

  assert.equal(guardMutation(mutation({ origin: "https://app.test", "content-type": "application/json" }, "{}")), null);
  assert.equal(guardMutation(mutation({ "sec-fetch-site": "same-origin", "content-type": "application/json" }, "{}")), null);
  assert.equal(guardMutation(mutation({ referer: "https://app.test/dashboard", "content-type": "application/json" }, "{}")), null);

  const previous = process.env.BETTER_AUTH_URL;
  delete process.env.BETTER_AUTH_URL;
  try {
    assert.throws(() => guardMutation(mutation({ origin: "https://app.test" })), (error: unknown) => error instanceof ApiError && error.status === 503);
  } finally {
    process.env.BETTER_AUTH_URL = previous;
  }
});

test("routeHandler: no-store, ApiError и защита от исключений", async () => {
  const event = (request: Request) => ({ request, params: {} }) as never;
  const plain = routeHandler<{ ok: boolean }>({
    resolve: () => ({ ok: true }),
    handler: () => new Response("ok"),
  });
  const response = await plain(event(new Request("https://app.test/api")));
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(await response.text(), "ok");

  const cached = routeHandler<{ ok: boolean }>({
    resolve: () => ({ ok: true }),
    handler: () => Response.json({ ok: true }, { headers: { "cache-control": "max-age=30" } }),
  });
  assert.equal((await cached(event(new Request("https://app.test/api")))).headers.get("cache-control"), "max-age=30");

  const blocked = routeHandler<never>({
    resolve: () => jsonError("Запрос отклонён", 403),
    handler: () => { throw new Error("handler must not run"); },
  });
  const blockedResponse = await blocked(event(new Request("https://app.test/api")));
  assert.equal(blockedResponse.status, 403);
  assert.equal(blockedResponse.headers.get("cache-control"), "no-store");

  const failing = routeHandler<{ ok: boolean }>({
    resolve: () => ({ ok: true }),
    handler: () => { throw new ApiError(503, "Недоступно", "unavailable"); },
  });
  const failedResponse = await failing(event(new Request("https://app.test/api")));
  assert.equal(failedResponse.status, 503);
  assert.deepEqual(await failedResponse.json(), { error: "Недоступно", code: "unavailable" });

});

test("takeRateLimit ограничивает серию запросов и выставляет retry-after", () => {
  const key = `test:${Date.now()}:${Math.random()}`;
  for (let index = 0; index < 120; index++) assert.equal(takeRateLimit(key), null);
  const limited = takeRateLimit(key);
  assert.equal(limited?.status, 429);
  assert.equal(limited?.headers.get("retry-after"), "60");
  assert.equal(limited?.headers.get("cache-control"), "no-store");
});

test("guildRoute: CSRF до авторизации, ошибки ApiError и no-store", async () => {
  let authorized = 0;
  let called = 0;
  const actor = { ok: true as const, user: { id: "u1", name: "User" }, discordAccount: { id: "a1", accountId: "111" } };
  const route = guildRoute<{ guildId: string }>(async (_request, ctx) => {
    called++;
    return json({ guildId: ctx.guildId, userName: ctx.user.name });
  }, { authorize: async () => { authorized++; return actor as never; } });
  const event = (request: Request, guildId = "123456789012345") => ({ request, params: { guildId } }) as never;

  const ok = await route(event(new Request("https://app.test/api/guilds/123456789012345/x", { headers: { cookie: "s" } })));
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { guildId: "123456789012345", userName: "User" });
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.equal(authorized, 1);
  assert.equal(called, 1);

  const csrf = await route(event(new Request("https://app.test/api/guilds/123456789012345/x", {
    method: "POST",
    headers: { origin: "https://evil.test", "content-type": "application/json" },
    body: "{}",
  })));
  assert.equal(csrf.status, 403);
  assert.equal(authorized, 1, "CSRF отклоняется до проверки доступа");
  assert.equal(called, 1);

  const deniedRoute = guildRoute(async () => json({ ok: true }), {
    authorize: async () => ({ ok: false as const, error: "Нет доступа.", status: 403 }) as never,
  });
  const denied = await deniedRoute(event(new Request("https://app.test/api/guilds/123456789012345/x")));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("cache-control"), "no-store");
  assert.deepEqual(await denied.json(), { error: "Нет доступа.", code: "forbidden" });

  const failingRoute = guildRoute(async () => { throw new ApiError(409, "Конфликт"); }, {
    authorize: async () => actor as never,
  });
  const failed = await failingRoute(event(new Request("https://app.test/api/guilds/123456789012345/x")));
  assert.equal(failed.status, 409);
  assert.deepEqual(await failed.json(), { error: "Конфликт", code: "conflict" });
  assert.equal(failed.headers.get("cache-control"), "no-store");
});

test("guildRoute: rate limit срабатывает до authorize", async () => {
  let calls = 0;
  const route = guildRoute(async () => json({ ok: true }), {
    authorize: async () => { calls++; return { ok: false as const, error: "Требуется авторизация.", status: 401 } as never; },
  });
  const event = (request: Request) => ({ request, params: { guildId: "123456789012345" } }) as never;
  for (let index = 0; index < 120; index++) {
    const response = await route(event(new Request("https://app.test/api/guilds/123456789012345/stats", { headers: { "x-real-ip": "10.2.0.1" } })));
    assert.equal(response.status, 401);
  }
  const limited = await route(event(new Request("https://app.test/api/guilds/123456789012345/stats", { headers: { "x-real-ip": "10.2.0.1" } })));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.equal(calls, 120, "заблокированный запрос не доходит до authorize");
});

test("adminRoute: rate limit срабатывает до проверки админа", async () => {
  let checks = 0;
  const route = adminRoute(async () => json({ ok: true }), {
    requireAdmin: async () => { checks++; return jsonError("Требуется авторизация.", 401); },
  });
  const event = (request: Request) => ({ request, params: {} }) as never;
  for (let index = 0; index < 120; index++) {
    const response = await route(event(new Request("https://app.test/api/admin", { headers: { "x-real-ip": "10.2.0.2" } })));
    assert.equal(response.status, 401);
  }
  const limited = await route(event(new Request("https://app.test/api/admin", { headers: { "x-real-ip": "10.2.0.2" } })));
  assert.equal(limited.status, 429);
  assert.equal(checks, 120, "заблокированный запрос не доходит до requireAdmin");
});

test("adminRoute: проверка админа, CSRF и rate limit", async () => {
  let calls = 0;
  const route = adminRoute<{ id: string }>(async (_request, params) => {
    calls++;
    return json({ id: params.id });
  }, { requireAdmin: async () => null });
  const event = (request: Request) => ({ request, params: { id: "g1" } }) as never;

  const ok = await route(event(new Request("https://app.test/api/admin/guilds/g1", { headers: { "x-real-ip": "10.1.0.1" } })));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.deepEqual(await ok.json(), { id: "g1" });

  const csrf = await route(event(new Request("https://app.test/api/admin/guilds/g1", {
    method: "POST",
    headers: { origin: "https://evil.test", "content-type": "application/json", "x-real-ip": "10.1.0.1" },
    body: "{}",
  })));
  assert.equal(csrf.status, 403);
  assert.equal(calls, 1);

  const blockedRoute = adminRoute(async () => json({ ok: true }), {
    requireAdmin: async () => jsonError("Админ-панель доступна только владельцу бота.", 403),
  });
  const blocked = await blockedRoute(event(new Request("https://app.test/api/admin/guilds/g1", { headers: { "x-real-ip": "10.1.0.2" } })));
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("cache-control"), "no-store");

  const limitedRoute = adminRoute(async () => json({ ok: true }), { requireAdmin: async () => null });
  for (let index = 0; index < 120; index++) {
    const response = await limitedRoute(event(new Request("https://app.test/api/admin/guilds/g1", { headers: { "x-real-ip": "10.1.0.3" } })));
    assert.equal(response.status, 200);
  }
  const limited = await limitedRoute(event(new Request("https://app.test/api/admin/guilds/g1", { headers: { "x-real-ip": "10.1.0.3" } })));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.equal(limited.headers.get("cache-control"), "no-store");
});

test("dashboard api: не падает на JSON-ошибке-примитиве", async () => {
  const { apiSend } = await import("../src/components/dashboard/api.ts");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("null", { status: 400, headers: { "content-type": "application/json" } });
  try {
    assert.deepEqual(await apiSend("/api/test", { method: "POST" }, "Запасная ошибка"), { ok: false, error: "Запасная ошибка" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
