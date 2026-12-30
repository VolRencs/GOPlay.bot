import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const { sniffImageType } = await import("../src/lib/uploads.ts");
const { serveUploadFile } = await import("../src/lib/upload-http.ts");
const { rejectOversized } = await import("../src/lib/http.ts");
const { ApiError } = await import("../src/lib/json.ts");

test("sniffImageType проверяет сигнатуру изображения, а не расширение", () => {
  assert.equal(sniffImageType(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), "png");
  assert.equal(sniffImageType(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0)), "jpeg");
  assert.equal(sniffImageType(new TextEncoder().encode("RIFF0000WEBP")), "webp");
  assert.equal(sniffImageType(new TextEncoder().encode("GIF89a")), "gif");
  assert.equal(sniffImageType(new TextEncoder().encode("<html>")), null);
});

const request = (length?: string) => ({
  headers: new Headers(length === undefined ? {} : { "content-length": length }),
}) as Request;

test("serveUploadFile отдаёт поток, ETag и 304, не выпускает путь наружу", async () => {
  const dir = mkdtempSync(join(tmpdir(), "goplay-upload-"));
  try {
    writeFileSync(join(dir, "a.png"), Uint8Array.of(1, 2, 3));
    const first = await serveUploadFile(dir, "a.png", "image/png", "private, max-age=300", {}, new Request("http://localhost/a.png"));
    assert.equal(first.status, 200);
    assert.equal(await first.arrayBuffer().then(buffer => buffer.byteLength), 3);
    const etag = first.headers.get("etag");
    assert.ok(etag);
    const cached = await serveUploadFile(dir, "a.png", "image/png", "private, max-age=300", {}, new Request("http://localhost/a.png", { headers: { "if-none-match": etag } }));
    assert.equal(cached.status, 304);
    const traversal = await serveUploadFile(dir, "../a.png", "image/png", "private, max-age=300", {}, new Request("http://localhost/a.png"));
    assert.equal(traversal.status, 404);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const statusOf = (run: () => void): number | null => {
  try { run(); return null; }
  catch (error) { return error instanceof ApiError ? error.status : -1; }
};

test("rejectOversized требует Content-Length", () => {
  assert.equal(statusOf(() => rejectOversized(request())), 411);
});

test("rejectOversized отклоняет битый или отрицательный размер", () => {
  for (const value of ["abc", "-1", "1.5", "NaN"]) {
    assert.equal(statusOf(() => rejectOversized(request(value), 10)), 400, value);
  }
});

test("rejectOversized блокирует тело больше лимита", () => {
  assert.equal(statusOf(() => rejectOversized(request("11"), 10)), 413);
  assert.equal(statusOf(() => rejectOversized(request("10"), 10)), null);
});
