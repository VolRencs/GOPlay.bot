import { strict as assert } from "node:assert";
import { test } from "node:test";

const { readFormDataJson, readJson, readJsonRecord, MAX_JSON_BYTES } = await import("../src/lib/http.ts");
const { jsonError } = await import("../src/lib/json.ts");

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
