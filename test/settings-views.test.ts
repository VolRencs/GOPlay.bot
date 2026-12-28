import { test } from "node:test";
import assert from "node:assert/strict";
import { seedGuilds, useTempDb } from "./helpers.ts";

useTempDb("goplay-settings-views-");
await seedGuilds(["g1"]);
const { stmt, welcomeQueries } = await import("../src/db/statements.ts");
const { describeChanges } = await import("../src/lib/dashboard-audit.ts");
const { autoroleState } = await import("../src/lib/settings-views.ts");
const {
  autoroleView, levelsState, levelsView, loggingState, loggingView,
  musicState, musicView, tempchannelsState, tempchannelsView, welcomeState, welcomeView,
} = await import("../src/lib/settings-views.ts");

test("welcome state defaults and diff", () => {
  const { state, exists } = welcomeState("g1");
  assert.equal(exists, false);
  assert.equal(state.message, "Добро пожаловать, {user}!");
  assert.equal(describeChanges(welcomeView(state), welcomeView({ ...state, message: "Hi" })), "Текст приветствия: Добро пожаловать, {user}! → Hi");
});

test("background upload keeps settings and enables the image", async () => {
  const { fromDto, welcomeDefaults } = await import("../src/contracts/welcome.ts");
  welcomeQueries.backgroundUpsert.run({
    ...fromDto({ ...welcomeDefaults, imageEnabled: true }),
    guild_id: "g1",
    background_path: "/uploads/welcome/123456789012345678-welcome-1700000000000-abcd1234.png",
  });
  const { state, exists } = welcomeState("g1");
  assert.equal(exists, true);
  assert.equal(state.imageEnabled, true);
  assert.equal(state.message, welcomeDefaults.message);
  assert.equal(state.goodbyeMessage, welcomeDefaults.goodbyeMessage);

  welcomeQueries.upsert.run({ ...fromDto({ ...state, message: "Custom" }), guild_id: "g1" });
  welcomeQueries.backgroundUpsert.run({
    ...fromDto({ ...welcomeDefaults, imageEnabled: true }),
    guild_id: "g1",
    background_path: "/uploads/welcome/123456789012345678-welcome-1700000000001-abcd1234.jpg",
  });
  const updated = welcomeState("g1").state;
  assert.equal(updated.message, "Custom");
  assert.equal(updated.imageEnabled, true);
  assert.equal(updated.backgroundPath, "/uploads/welcome/123456789012345678-welcome-1700000000001-abcd1234.jpg");

  welcomeQueries.clearBackground.run("g1");
  const cleared = welcomeState("g1").state;
  assert.equal(cleared.backgroundPath, null);
  assert.equal(cleared.imageEnabled, true);
  assert.equal(cleared.message, "Custom");
});

test("logging state merges defaults and diff", () => {
  const { state, exists } = loggingState("g1");
  assert.equal(exists, false);
  assert.equal(state.categories.member_join, true);
  assert.equal(describeChanges(loggingView(state), loggingView({ ...state, channelId: "123456789012345" })), "Канал: — → <#123456789012345>");
});

test("music state defaults and diff", () => {
  const { state, exists } = musicState("g1");
  assert.equal(exists, false);
  assert.equal(state.playlistsEnabled, true);
  assert.equal(describeChanges(musicView(state), musicView({ ...state, leaveAfterSeconds: 60 })), "Автовыход: 5 мин → 1 мин");
});

test("levels state defaults and diff", () => {
  const { state, exists } = levelsState("g1");
  assert.equal(exists, false);
  assert.equal(state.settings.xpPerMessage, 10);
  assert.equal(describeChanges(levelsView(state), levelsView({ ...state, settings: { ...state.settings, enabled: true } })), "Система уровней: выкл → вкл");
});

test("autorole state defaults and diff", () => {
  const { state, exists } = autoroleState("g1");
  assert.equal(exists, false);
  assert.equal(state.enabled, false);
  assert.equal(describeChanges(autoroleView(state), autoroleView({ ...state, enabled: true })), "Включено: выкл → вкл");
});

test("upsert helper increments metrics instead of replacing them", async () => {
  stmt.metric.run({ guild_id: "g1", day: "2026-01-01", joins: 1, leaves: 0, messages: 2, moderation: 0 });
  stmt.metric.run({ guild_id: "g1", day: "2026-01-01", joins: 2, leaves: 1, messages: 3, moderation: 4 });
  const { db } = await import("../src/db/database.ts");
  const row = db.prepare("SELECT joins,leaves,messages,moderation FROM guild_daily_metrics WHERE guild_id=? AND day=?").get("g1", "2026-01-01") as { joins: number; leaves: number; messages: number; moderation: number };
  assert.deepEqual({ ...row }, { joins: 3, leaves: 1, messages: 5, moderation: 4 });
});

test("tempchannels view tracks every template field", () => {
  const { state, exists } = tempchannelsState("g1");
  assert.equal(exists, false);
  assert.equal(state.presets.length, 0);
  const base = {
    name: "Room",
    triggerChannelIds: ["2", "1"],
    config: { categoryId: null, nameTemplate: "Room {username}", userLimit: 0, canRename: true, canManageAccess: true, canClose: true },
  };
  const before = tempchannelsView({ presets: [base] });
  assert.notDeepEqual(before, tempchannelsView({ presets: [{ ...base, config: { ...base.config, userLimit: 5 } }] }));
  assert.notDeepEqual(before, tempchannelsView({ presets: [{ ...base, config: { ...base.config, canRename: false } }] }));
  assert.notDeepEqual(before, tempchannelsView({ presets: [{ ...base, triggerChannelIds: ["3", "1"] }] }));
  assert.deepEqual(tempchannelsView({ presets: [{ ...base, triggerChannelIds: ["1", "2"] }] }), before);
});
