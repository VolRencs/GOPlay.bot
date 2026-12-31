import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { seedGuilds, useTempDb } from "./helpers.ts";

useTempDb("goplay-rank-");
const { db } = await import("../src/db/database.ts");
const { insertUnlockedCard } = await import("../src/db/achievements.ts");
const { userPreferencesQueries } = await import("../src/db/statements.ts");
const { rankCardData } = await import("../src/lib/rank/service.ts");
const { renderRankCard, renderRankCardBackground, RANK_CARD_WIDTH, RANK_CARD_HEIGHT } = await import("../src/lib/rank/render.ts");
const { RANK_CARD_DESIGNS, rankCardDesign, rankCardSpectrum, isLightRankCard, DEFAULT_RANK_CARD } = await import("../src/lib/rank/designs.ts");
const { RANK_CARD_IDS } = await import("../src/contracts/achievements.ts");
const { paintRankArt } = await import("../src/lib/rank/art.ts");

await seedGuilds(["g1"]);
db.prepare("INSERT INTO member_levels(guild_id,user_id,xp,level,messages,voice_seconds) VALUES(?,?,?,?,?,?)")
  .run("g1", "u1", 250, 3, 42, 7_200);

test("rank: данные карточки, fallback недоступного стиля и выбор открытого стиля", () => {
  userPreferencesQueries.setRankCard.run("u1", "legend", Date.now(), Date.now());
  const fallback = rankCardData("g1", "u1");
  assert.equal(fallback.card, DEFAULT_RANK_CARD);
  assert.equal(fallback.level, 3);
  assert.equal(fallback.messages, 42);
  assert.equal(fallback.voiceSeconds, 7_200);
  assert.ok(fallback.rank >= 1);

  insertUnlockedCard("u1", "neon", Date.now());
  userPreferencesQueries.setRankCard.run("u1", "neon", Date.now(), Date.now());
  assert.equal(rankCardData("g1", "u1").card, "neon");
  assert.equal(rankCardData("g1", "u1").level, 3);
});

test("rank: каталог дизайнов содержит базовые и открываемые стили", () => {
  assert.deepEqual(RANK_CARD_DESIGNS.map(design => design.id), RANK_CARD_IDS);
  assert.equal(new Set(RANK_CARD_DESIGNS.map(design => design.id)).size, RANK_CARD_DESIGNS.length);
  assert.ok(rankCardSpectrum(rankCardDesign("legend")!).length >= 5);
  assert.equal(isLightRankCard(rankCardDesign("light")!), true);
  assert.equal(rankCardDesign("classic")?.requiredSeries, null);
  assert.equal(rankCardDesign("classic")?.kind, "base");
  assert.equal(rankCardDesign("neon")?.requiredSeries, "music");
  assert.equal(rankCardDesign("neon")?.kind, "achievement");
  assert.equal(rankCardDesign("legend")?.requiresAllSeries, true);
  assert.equal(rankCardDesign("legend")?.kind, "legend");
  assert.ok(rankCardDesign("legend")?.spectrum?.length);
});

test("rank: каждый стиль карточки имеет уникальный фон", () => {
  const hashes = new Set<string>();
  for (const design of RANK_CARD_DESIGNS) {
    const hash = createHash("sha256").update(renderRankCardBackground(design, 0.5)).digest("hex");
    hashes.add(hash);
  }
  assert.equal(hashes.size, RANK_CARD_DESIGNS.length);
});

test("rank: превью и серверный рендер используют общий художник фона", () => {
  const design = rankCardDesign("justice")!;
  const first = paintRankArt(design, 0.5, 2);
  const second = paintRankArt(design, 0.5, 2);
  assert.equal(first.pixelWidth, 500);
  assert.equal(first.pixelHeight, 170);
  assert.equal(first.pixels.length, 500 * 170 * 3);
  assert.deepEqual(first.pixels, second.pixels);
  assert.equal(first.toRgba().length, 500 * 170 * 4);
  assert.notDeepEqual(first.pixels, paintRankArt(design, 0.5).pixels, "суперсэмплирование сглаживает края");
});

test("rank: PNG-фон и карточка рендерятся в заданном размере", async () => {
  const background = renderRankCardBackground(rankCardDesign("classic")!, 0.5);
  assert.equal(Buffer.from(background.subarray(0, 8)).toString("hex"), "89504e470d0a1a0a");
  assert.equal(Buffer.from(background).readUInt32BE(16), RANK_CARD_WIDTH);
  assert.equal(Buffer.from(background).readUInt32BE(20), RANK_CARD_HEIGHT);

  const data = rankCardData("g1", "u1");
  const png = await renderRankCard({ data, displayName: "Тестер", guildName: "Сервер", avatarUrl: "", lang: "ru" });
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), RANK_CARD_WIDTH);
  assert.equal(png.readUInt32BE(20), RANK_CARD_HEIGHT);

  const other = await renderRankCard({ data: { ...data, card: "light" }, displayName: "Тестер", guildName: "Сервер", avatarUrl: "", lang: "ru" });
  assert.equal(png.equals(other), false);
});
