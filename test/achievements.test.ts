import assert from "node:assert/strict";
import { test } from "node:test";
import { seedGuilds, useTempDb } from "./helpers.ts";

useTempDb("goplay-achievements-");
const { db } = await import("../src/db/database.ts");
const { saveAchievementSettingsRow, replaceAchievementOverrides, deleteGuildAchievementProgress } = await import("../src/db/achievements.ts");
const { normalizeAchievementsSettings, parseAchievementsInput, defaultAchievementsSettings, ACHIEVEMENT_SERIES_KEYS } = await import("../src/contracts/achievements.ts");
const {
  evaluateAchievements, evaluateActivityAchievements, memberAchievementProgress, profileAchievements,
  recordAchievementMetric, unlockedCardIds, isRankCardUnlocked,
} = await import("../src/lib/achievements/service.ts");
const { ACHIEVEMENT_SERIES } = await import("../src/lib/achievements/catalog.ts");
const { bumpSettingsVersion } = await import("../src/lib/settings-cache.ts");

await seedGuilds(["g1", "g2"]);

function enableGuild(guildId: string): void {
  saveAchievementSettingsRow(guildId, true, false, null);
  replaceAchievementOverrides(guildId, ACHIEVEMENT_SERIES_KEYS.map(key => ({ series_key: key, enabled: true })));
  bumpSettingsVersion(guildId);
}

function setLevelMetrics(guildId: string, userId: string, values: { xp: number; level: number; messages: number; voiceSeconds: number }): void {
  db.prepare("DELETE FROM member_levels WHERE guild_id=? AND user_id=?").run(guildId, userId);
  db.prepare("INSERT INTO member_levels(guild_id,user_id,xp,level,messages,voice_seconds) VALUES(?,?,?,?,?,?)")
    .run(guildId, userId, values.xp, values.level, values.messages, values.voiceSeconds);
}

test("achievements: тиры, отдельный прогресс по серверам и постоянное открытие карточки", () => {
  enableGuild("g1");
  enableGuild("g2");

  assert.deepEqual(evaluateAchievements("g1", "u1"), []);
  const first = recordAchievementMetric("g1", "u1", "music_tracks", 1);
  assert.equal(first.some(entry => entry.seriesKey === "music" && entry.tier === 1), true);
  assert.equal(memberAchievementProgress("g1", "u1").find(entry => entry.key === "music")?.tier, 1);
  assert.equal(memberAchievementProgress("g2", "u1").find(entry => entry.key === "music")?.tier, 0);

  recordAchievementMetric("g1", "u1", "music_tracks", 9);
  assert.equal(memberAchievementProgress("g1", "u1").find(entry => entry.key === "music")?.tier, 2);
  assert.equal(isRankCardUnlocked("u1", "neon"), false);

  const maxUnlocks = recordAchievementMetric("g1", "u1", "music_tracks", 90);
  assert.equal(maxUnlocks.some(entry => entry.seriesKey === "music" && entry.tier === 4 && entry.cardId === "neon"), true);
  assert.equal(isRankCardUnlocked("u1", "neon"), true);
  assert.equal(unlockedCardIds("u1").includes("neon"), true);
  assert.equal(unlockedCardIds("u1").includes("classic"), true);
  assert.equal(unlockedCardIds("u1").includes("legend"), false);
  assert.deepEqual(recordAchievementMetric("g1", "u1", "music_tracks", 100), []);
});

test("achievements: активность из member_levels и метрики событий/апелляций", () => {
  enableGuild("g1");
  setLevelMetrics("g1", "u2", { xp: 100, level: 5, messages: 100, voiceSeconds: 3600 });
  evaluateActivityAchievements("g1", ["u2"]);
  const progress = new Map(memberAchievementProgress("g1", "u2").map(entry => [entry.key, entry]));
  assert.equal(progress.get("messages")?.tier, 2);
  assert.equal(progress.get("voice")?.tier, 1);
  assert.equal(progress.get("levels")?.tier, 1);
  assert.equal(progress.get("events")?.tier, 0);

  recordAchievementMetric("g1", "u2", "events_joined", 5);
  recordAchievementMetric("g1", "u2", "appeals_approved", 1);
  const next = new Map(memberAchievementProgress("g1", "u2").map(entry => [entry.key, entry]));
  assert.equal(next.get("events")?.tier, 2);
  assert.equal(next.get("appeals")?.tier, 1);
});

test("achievements: все серии на максимуме открывают legend, карточки переживают очистку", () => {
  enableGuild("g1");
  setLevelMetrics("g1", "u3", { xp: 999_999, level: 50, messages: 10_000, voiceSeconds: 360_000 });
  recordAchievementMetric("g1", "u3", "events_joined", 100);
  recordAchievementMetric("g1", "u3", "appeals_approved", 10);
  recordAchievementMetric("g1", "u3", "music_tracks", 100);
  evaluateAchievements("g1", "u3");
  const unlocked = unlockedCardIds("u3");
  for (const series of ACHIEVEMENT_SERIES) assert.equal(unlocked.includes(series.cardId), true, series.key);
  assert.equal(unlocked.includes("legend"), true);

  deleteGuildAchievementProgress("g1");
  assert.equal(isRankCardUnlocked("u3", "legend"), true);
  assert.equal(isRankCardUnlocked("u3", "chat"), true);
});

test("achievements: профиль показывает прогресс только по серверам с данными", () => {
  const profile = profileAchievements("u3");
  assert.equal(profile.some(entry => entry.guildId === "g1"), true);
  assert.equal(profile.every(entry => entry.series.length === ACHIEVEMENT_SERIES.length), true);
});

test("achievements settings: парсинг и валидация", () => {
  const defaults = normalizeAchievementsSettings(defaultAchievementsSettings);
  assert.equal(defaults.series.length, ACHIEVEMENT_SERIES.length);
  assert.equal(parseAchievementsInput({ ...defaults, notifyEnabled: true, notifyChannelId: null }).ok, false);
  const parsed = parseAchievementsInput({ ...defaults, enabled: true, notifyEnabled: true, notifyChannelId: "123456789012345678", series: [{ key: "music", enabled: false }] });
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.value.series.find(entry => entry.key === "music")?.enabled, false);
    assert.equal(parsed.value.series.find(entry => entry.key === "messages")?.enabled, true);
  }
});

test("achievements: отключённая серия не разблокируется", () => {
  enableGuild("g2");
  replaceAchievementOverrides("g2", ACHIEVEMENT_SERIES_KEYS.map(key => ({ series_key: key, enabled: key !== "messages" })));
  bumpSettingsVersion("g2");
  setLevelMetrics("g2", "u4", { xp: 0, level: 0, messages: 10, voiceSeconds: 0 });
  evaluateActivityAchievements("g2", ["u4"]);
  assert.equal(memberAchievementProgress("g2", "u4").find(entry => entry.key === "messages")?.tier, 0);
});

