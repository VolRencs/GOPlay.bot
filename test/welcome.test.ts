import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWelcomeSvg, clampImageSize, MAX_IMAGE_PIXELS, parseImageConfig, welcomeLayout } from "../src/lib/welcome.ts";
import { getWelcomeRenderer, normalizeWelcomeImage, probeWelcomeImage } from "../src/lib/welcome-render.ts";
import { logger } from "../src/lib/logger.ts";

const { welcomeImage } = await import("../src/bot/utils/welcome-image.ts");
const baseInput = { avatar: "", name: "Тестовый участник", server: "Тестовый сервер", count: 1 };

test("welcomeLayout: масштабирует дизайн 900x480", () => {
  const config = parseImageConfig(undefined);
  assert.deepEqual(welcomeLayout(config, 900, 480), {
    width: 900,
    height: 480,
    avatar: { cx: 450, cy: 175, rx: 82, ry: 82 },
    title: { x: 450, y: 315, size: 38, color: "#f8fafc" },
    subtitle: { x: 450, y: 360, size: 22, color: "#e2e8f0" },
  });

  const scaled = welcomeLayout(config, 1800, 960);
  assert.deepEqual(scaled.avatar, { cx: 900, cy: 350, rx: 164, ry: 164 });
  assert.deepEqual(scaled.title, { x: 900, y: 630, size: 76, color: "#f8fafc" });
  assert.deepEqual(scaled.subtitle, { x: 900, y: 720, size: 44, color: "#e2e8f0" });
});

test("welcomeLayout: сохраняет SVG-правило scaleX для размеров", () => {
  const config = parseImageConfig(undefined);
  const layout = welcomeLayout(config, 1800, 480);
  assert.deepEqual(layout.avatar, { cx: 900, cy: 175, rx: 164, ry: 164 });
  assert.equal(layout.title.size, 76);
  assert.equal(layout.title.y, 315);
});

test("clampImageSize: ограничивает максимальную сторону пропорционально", () => {
  assert.deepEqual(clampImageSize(8000, 4000), { width: 2560, height: 1280 });
  assert.deepEqual(clampImageSize(2560, 2560), { width: 2000, height: 2000 });
  assert.deepEqual(clampImageSize(900, 480), { width: 900, height: 480 });
  assert.deepEqual(clampImageSize(0, 0), { width: 1, height: 1 });
});

test("buildWelcomeSvg: использует те же координаты, что native-рендер", () => {
  const config = parseImageConfig(undefined);
  const svg = buildWelcomeSvg({
    backgroundWidth: 900,
    backgroundHeight: 480,
    avatarHref: "/avatar.png",
    title: "Новый участник",
    subtitle: "Добро пожаловать",
    config,
  });
  const ellipse = svg.match(/<ellipse\b[^>]*>/)?.[0] ?? "";
  assert.match(ellipse, /cx="450"/);
  assert.match(ellipse, /cy="175"/);
  assert.match(ellipse, /rx="82"/);
  assert.match(ellipse, /ry="82"/);
  const texts = [...svg.matchAll(/<text\b[^>]*>/g)].map(match => match[0]);
  assert.ok(texts.some(text => /x="450"/.test(text) && /y="315"/.test(text) && /font-size="38"/.test(text)));
  assert.ok(texts.some(text => /x="450"/.test(text) && /y="360"/.test(text) && /font-size="22"/.test(text)));
});


test("welcomeImage: рендерит PNG через welcome-render", async () => {
  const png = await welcomeImage(baseInput);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 900);
  assert.equal(png.readUInt32BE(20), 480);
});

test("welcomeImage: повторный рендер попадает в нативный output cache", async () => {
  const input = { ...baseInput, name: "Кэш-тест" };
  const first = await welcomeImage(input);
  const renderer = await getWelcomeRenderer();
  const hits = renderer.stats.outputCacheHits;
  const second = await welcomeImage(input);
  assert.equal(second.equals(first), true);
  assert.equal(renderer.stats.outputCacheHits, hits + 1);
});

test("welcome-render: probe и normalize работают напрямую", async () => {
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
  await assert.rejects(welcomeImage({ ...baseInput, backgroundPath: "/uploads/welcome/123456789012345678-welcome-missing.jpg" }));
});
