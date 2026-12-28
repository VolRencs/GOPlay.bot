import assert from "node:assert/strict";
import { test } from "node:test";
import { getWelcomeRenderer, normalizeWelcomeImage, probeWelcomeImage } from "../src/lib/welcome-render.ts";
import { MAX_IMAGE_PIXELS } from "../src/lib/welcome.ts";
import { logger } from "../src/lib/logger.ts";

const baseInput = { avatar: "", name: "Тестовый участник", server: "Тестовый сервер", count: 1 };

test("welcomeImage: рендерит PNG через welcome-render", async () => {
  const { welcomeImage } = await import("../src/bot/utils/welcome-image.ts");
  const png = await welcomeImage(baseInput);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 900);
  assert.equal(png.readUInt32BE(20), 480);
});

test("welcomeImage: повторный рендер попадает в нативный output cache", async () => {
  const { welcomeImage } = await import("../src/bot/utils/welcome-image.ts");
  const input = { ...baseInput, name: "Кэш-тест" };
  const first = await welcomeImage(input);
  const renderer = await getWelcomeRenderer();
  const hits = renderer.stats.outputCacheHits;
  const second = await welcomeImage(input);
  assert.equal(second.equals(first), true);
  assert.equal(renderer.stats.outputCacheHits, hits + 1);
});

test("welcome-render: probe и normalize работают напрямую", async () => {
  const { welcomeImage } = await import("../src/bot/utils/welcome-image.ts");
  const png = await welcomeImage({ ...baseInput, name: "Probe-тест" });
  const info = await probeWelcomeImage(png);
  assert.deepEqual({ width: info.width, height: info.height, format: info.format }, { width: 900, height: 480, format: "png" });
  const normalized = await normalizeWelcomeImage(png, {
    maxDimension: 2560,
    maxPixels: MAX_IMAGE_PIXELS,
    format: "jpeg",
    quality: 88,
  });
  assert.equal(normalized.format, "jpeg");
  assert.equal(normalized.width, 900);
  assert.equal(normalized.height, 480);
  assert.equal(normalized.data[0], 0xff);
  assert.equal(normalized.data[1], 0xd8);
});

test("welcomeImage: отсутствующий фон — ошибка без fallback-градиента", async (t) => {
  t.mock.method(logger, "warn", () => {});
  const { welcomeImage } = await import("../src/bot/utils/welcome-image.ts");
  await assert.rejects(welcomeImage({ ...baseInput, backgroundPath: "/uploads/welcome/123456789012345678-welcome-missing.jpg" }));
});
