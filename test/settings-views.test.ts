import { test } from "node:test";
import assert from "node:assert/strict";
import { seedGuilds, useTempDb } from "./helpers.ts";
import { fromDto, welcomeDefaults } from "../src/contracts/welcome.ts";
import { SETTINGS_KEYS } from "../src/contracts/dashboard.ts";
import { levelDefaultsDto } from "../src/contracts/levels.ts";
import { musicDefaults } from "../src/contracts/music.ts";
import { loggingDefaults } from "../src/contracts/logging.ts";

useTempDb("goplay-settings-views-");
await seedGuilds(["g1"]);
const { db } = await import("../src/db/database.ts");
const { stmt, welcomeQueries } = await import("../src/db/statements.ts");
const { describeChanges } = await import("../src/lib/dashboard-audit.ts");
const {
  SETTINGS_SECTIONS, autoroleState, autoroleView, levelsState, levelsView, loggingState, loggingView,
  musicState, musicView, musicSettingsFor, tempchannelsState, tempchannelsView, welcomeState, welcomeView,
} = await import("../src/settings/index.ts");
const { describeChanges: auditDescribe } = await import("../src/lib/dashboard-audit.ts");

test("welcome state defaults and diff", () => {
  const { state, exists } = welcomeState("g1");
  assert.equal(exists, false);
  assert.equal(state.message, "Добро пожаловать, {user}!");
  assert.equal(describeChanges(welcomeView(state), welcomeView({ ...state, message: "Hi" })), "Текст приветствия: Добро пожаловать, {user}! → Hi");
});

test("background upload keeps settings and enables the image", async () => {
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

test("реестр настроек покрывает все endpoint-ключи и совпадает по ключам", () => {
  assert.deepEqual(Object.keys(SETTINGS_SECTIONS).sort(), [...SETTINGS_KEYS].sort());
  for (const [key, section] of Object.entries(SETTINGS_SECTIONS)) assert.equal(section.key, key);
});

test("music settings: playlists по умолчанию включены и роли пусты", () => {
  const settings = musicSettingsFor("g-default");
  assert.equal(settings.playlists_enabled, true);
  assert.deepEqual(settings.playlist_role_ids, []);
});

test("music settings: ограничения плейлистов читаются из строки", () => {
  db.prepare("INSERT INTO music_settings(guild_id, playlists_enabled, playlist_role_ids_json) VALUES(?,?,?)")
    .run("g-restricted", 0, '["123456789012345678","987654321098765432"]');
  const settings = musicSettingsFor("g-restricted");
  assert.equal(settings.playlists_enabled, false);
  assert.deepEqual(settings.playlist_role_ids, ["123456789012345678", "987654321098765432"]);
});

test("describeChanges: только изменённые скаляры в формате было → стало", () => {
  assert.equal(
    auditDescribe({ "Канал": null, "XP": 10, "Режим": true }, { "Канал": "<#1>", "XP": 10, "Режим": false }),
    "Канал: — → <#1> · Режим: вкл → выкл",
  );
});

test("describeChanges: массивы — добавлено и убрано", () => {
  assert.equal(
    auditDescribe({ "Роли": ["<@&1>", "<@&2>"] }, { "Роли": ["<@&2>", "<@&3>"] }),
    "Роли: добавлено <@&3>; убрано <@&1>",
  );
});

test("describeChanges: без изменений — пустая строка", () => {
  assert.equal(auditDescribe({ "A": 1, "B": ["x"] }, { "A": 1, "B": ["x"] }), "");
});

test("describeChanges: opaque-поля и обрезка длинных значений", () => {
  assert.equal(auditDescribe({ "Конфиг": "a" }, { "Конфиг": "b" }, { "Конфиг": "изменён" }), "Конфиг: изменён");
  assert.equal(auditDescribe({ "Текст": "коротко" }, { "Текст": "я".repeat(200) }), `Текст: коротко → ${"я".repeat(77)}…`);
});

test("describeChanges: итог ограничен 480 символами", () => {
  const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
  for (let index = 0; index < 60; index++) { before[`Поле ${index}`] = "a"; after[`Поле ${index}`] = "b"; }
  const summary = auditDescribe(before, after);
  assert.ok(summary.length <= 480);
  assert.ok(summary.endsWith("…"));
});

test("settings sections validate, save and read back without Discord resources", async () => {
  await SETTINGS_SECTIONS.autorole.validate!("g1", { enabled: false, roleId: null });
  await assert.rejects(async () => { await SETTINGS_SECTIONS.autorole.validate!("g1", { enabled: true, roleId: null }); }, /Выберите роль/);
  SETTINGS_SECTIONS.autorole.save("g1", { enabled: true, roleId: "123456789012345678" });
  assert.deepEqual(autoroleState("g1").state, { enabled: true, roleId: "123456789012345678" });

  const levels = { settings: { ...levelDefaultsDto, ignoredChannelIds: [], ignoredRoleIds: [] }, rewards: [] };
  await SETTINGS_SECTIONS.levels.validate!("g1", levels);
  SETTINGS_SECTIONS.levels.save("g1", levels);
  assert.equal(levelsState("g1").exists, true);

  await SETTINGS_SECTIONS.logging.validate!("g1", loggingDefaults);
  SETTINGS_SECTIONS.logging.save("g1", loggingDefaults);
  assert.equal(loggingState("g1").exists, true);

  await SETTINGS_SECTIONS.music.validate!("g1", musicDefaults);
  SETTINGS_SECTIONS.music.save("g1", musicDefaults);
  assert.equal(musicSettingsFor("g1").leave_after_seconds, 300);

  const emptyTemp = { presets: [] };
  await SETTINGS_SECTIONS.tempchannels.validate!("g1", emptyTemp);
  SETTINGS_SECTIONS.tempchannels.save("g1", {
    presets: [{ name: "Room", triggerChannelIds: ["123456789012345678"], config: { categoryId: null, nameTemplate: "Room", userLimit: 5, canRename: true, canManageAccess: true, canClose: true } }],
  });
  assert.equal(tempchannelsState("g1").state.presets.length, 1);
  assert.deepEqual(SETTINGS_SECTIONS.tempchannels.respond!("g1", emptyTemp), { presets: [{ id: 1, name: "Room", triggerChannelIds: ["123456789012345678"], config: { categoryId: null, nameTemplate: "Room", userLimit: 5, canRename: true, canManageAccess: true, canClose: true } }] });

  const welcome = { ...welcomeDefaults, imageConfig: { ...welcomeDefaults.imageConfig } };
  await SETTINGS_SECTIONS.welcome.validate!("g1", welcome);
  SETTINGS_SECTIONS.welcome.save("g1", welcome);
  assert.equal(welcomeState("g1").exists, true);

  SETTINGS_SECTIONS.lang.save("g1", "en");
  assert.deepEqual(SETTINGS_SECTIONS.lang.get!("g1"), { lang: "en" });
});

test("ApiError exposes status, message and optional code", async () => {
  const { ApiError } = await import("../src/lib/json.ts");
  const error = new ApiError(503, "Недоступно", "unavailable");
  assert.equal(error.status, 503);
  assert.equal(error.message, "Недоступно");
  assert.equal(error.code, "unavailable");
  assert.equal(error.name, "ApiError");
});
