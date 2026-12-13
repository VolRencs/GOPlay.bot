import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const { rejectOversized, serveUploadFile, sniffImageType } = await import("../src/lib/uploads.ts");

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

test("rejectOversized требует Content-Length", () => {
  assert.equal(rejectOversized(request())?.status, 411);
});

test("rejectOversized отклоняет битый или отрицательный размер", () => {
  for (const value of ["abc", "-1", "1.5", "NaN"]) {
    assert.equal(rejectOversized(request(value), 10)?.status, 400, value);
  }
});

test("rejectOversized блокирует тело больше лимита", () => {
  assert.equal(rejectOversized(request("11"), 10)?.status, 413);
  assert.equal(rejectOversized(request("10"), 10), null);
});
