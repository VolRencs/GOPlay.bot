import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAppealListQuery, parseAppealReviewInput, toDto as toAppeal } from "../src/contracts/appeals.ts";
import { SETTINGS_KEYS, parseLangInput, settingsEndpoint, toAuditDto as toAudit } from "../src/contracts/dashboard.ts";
import { toDto as toEmbed, sendingToDto } from "../src/contracts/embeds.ts";
import { parseLoggingInput } from "../src/contracts/logging.ts";
import { fromDto as fromLevels, levelDefaultsDto, parseLevelsInput, toDto as toLevels } from "../src/contracts/levels.ts";
import { fromDto as fromMusic, musicDefaults, parseMusicInput, toDto as toMusic } from "../src/contracts/music.ts";
import { emptyRolePanelForm, groupRolePanels, parseAutoroleInput, rolePanelFormFromDraft, rolePanelFormFromSaved, toDto as toRole } from "../src/contracts/roles.ts";
import { parseTempchannelsInput, toDto as toTempPreset } from "../src/contracts/tempchannels.ts";
import { fromDto as fromWelcome, parseWelcomeInput, toDto as toWelcome, welcomeDefaults } from "../src/contracts/welcome.ts";
import { welcomeValues } from "../src/lib/welcome.ts";
import { field, parseSchema } from "../src/contracts/fields.ts";

test("welcome DTO converts booleans and image config", () => {
  const dto = toWelcome({ enabled: 1, channel_id: "1", message: "Hi", image_enabled: 0, background_path: null, image_config_json: "{}", goodbye_enabled: 1, goodbye_channel_id: null, goodbye_message: "Bye" });
  assert.equal(dto.enabled, true);
  assert.equal(dto.imageEnabled, false);
  assert.equal(dto.imageConfig.avatarWidth, 164);
  const row = fromWelcome(dto);
  assert.equal(row.enabled, 1);
  assert.equal(row.goodbye_enabled, 1);
});

test("levels DTO converts snake_case settings", () => {
  const dto = fromLevels({
    settings: {
      enabled: true, xpPerMessage: 12, messageCooldownSeconds: 30, minMessageLength: 2,
      xpPerVoiceMinute: 4, baseXp: 120, growthPercent: 8,
      ignoredChannelIds: ["1"], ignoredRoleIds: ["2"], notifyMode: "dm", notifyChannelId: null,
    },
    rewards: [{ level: 2, roleId: "3" }],
  });
  assert.equal(dto.settings.xp_per_message, 12);
  assert.equal(dto.rewards[0]?.role_id, "3");
  const back = toLevels(dto);
  assert.equal(back.settings.xpPerMessage, 12);
  assert.equal(back.rewards[0]?.roleId, "3");
  const parsed = parseLevelsInput({ settings: { ...levelDefaultsDto, ignoredChannelIds: ["123456789012345678", "234567890123456789"] }, rewards: [] });
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.deepEqual(parsed.value.settings.ignoredChannelIds, ["123456789012345678", "234567890123456789"]);
});

test("music DTO converts snake_case settings", () => {
  const dto = fromMusic({ commandChannelId: "1", voiceChannelIds: ["2"], allowedRoleIds: ["3"], leaveAfterSeconds: 60, playlistsEnabled: true, playlistRoleIds: ["4"] });
  assert.equal(dto.command_channel_id, "1");
  assert.equal(dto.voice_channel_ids[0], "2");
  const back = toMusic(dto);
  assert.equal(back.commandChannelId, "1");
  assert.equal(back.playlistRoleIds[0], "4");
});

test("embed and sending DTOs expose camelCase", () => {
  const embed = toEmbed({ id: 1, name: "E", payload_json: '{"title":"T"}', mode: "embed", updated_at: 10, channel_id: "2", message_id: "3" });
  assert.equal(embed.payload.title, "T");
  assert.equal(embed.channelId, "2");
  const sending = sendingToDto({ id: 1, embed_id: 2, channel_id: "3", message_id: "4", sent_at: 5 });
  assert.deepEqual(sending, { id: 1, embedId: 2, channelId: "3", messageId: "4", sentAt: 5 });
});

test("role, appeal, audit and temp DTOs expose camelCase", () => {
  const role = toRole({ id: 1, channel_id: "2", message_id: "3", title: "T", style: "buttons", role_limit: 2, role_mode: "toggle", notify_enabled: 1, notify_template: null, role_id: "4", label: "L", emoji: null, button_color: "primary" });
  assert.equal(role.notifyEnabled, true);
  assert.equal(role.channelId, "2");
  const appeal = toAppeal({ id: 1, number: 2, guild_id: "3", user_id: "4", punishment_id: 5, type: "warn", reason: "r", moderator_comment: null, status: "pending", created_at: 6, updated_at: 7, reviewed_by: "9", reviewed_at: 10, punishment_reason: "p", punishment_created_at: 8 }, new Map([["4", "Участник"], ["9", "Модератор"]]));
  assert.equal(appeal.punishmentReason, "p");
  assert.equal(appeal.createdAt, 6);
  assert.equal(appeal.userName, "Участник");
  assert.equal(appeal.reviewerName, "Модератор");
  const audit = toAudit({ id: 1, user_name: "U", section: "S", summary: "M", created_at: 9 });
  assert.equal(audit.userName, "U");
  assert.equal(audit.createdAt, 9);
  const preset = toTempPreset({ id: 1, name: "P", trigger_channel_ids_json: '["2"]', category_id: null, name_template: "T", user_limit: 0, can_rename: 1, can_manage_access: 0, can_close: 1 });
  assert.equal(preset.triggerChannelIds[0], "2");
  assert.equal(preset.config.canRename, true);
  assert.equal(preset.config.canManageAccess, false);
});

test("settings registry maps every key to its endpoint", () => {
  assert.equal(new Set(SETTINGS_KEYS).size, SETTINGS_KEYS.length);
  for (const key of SETTINGS_KEYS) assert.equal(settingsEndpoint("g1", key), `/api/guilds/g1/${key}`);
});

test("contract parsers accept valid input and reject invalid values", () => {
  assert.equal(parseLoggingInput({ channelId: null, categories: { member_join: false } }).ok, true);
  assert.equal(parseLoggingInput({ channelId: "bad" }).ok, false);
  assert.equal(parseLangInput({ lang: "en" }).ok, true);
  assert.equal(parseLangInput({ lang: "fr" }).ok, false);
  assert.equal(parseAutoroleInput({ enabled: true, roleId: "123456789012345" }).ok, true);
  assert.equal(parseAutoroleInput({ enabled: true, roleId: "bad" }).ok, false);
  assert.equal(parseMusicInput({ ...musicDefaults }, musicDefaults).ok, true);
  const partialMusic = parseMusicInput({ playlistsEnabled: false }, { ...musicDefaults, commandChannelId: "123456789012345", voiceChannelIds: ["123456789012346"], allowedRoleIds: ["123456789012347"], leaveAfterSeconds: 900 });
  assert.ok(partialMusic.ok);
  assert.equal(partialMusic.value.commandChannelId, "123456789012345", "частичный PUT не сбрасывает канал");
  assert.deepEqual(partialMusic.value.voiceChannelIds, ["123456789012346"], "частичный PUT не сбрасывает каналы");
  assert.deepEqual(partialMusic.value.allowedRoleIds, ["123456789012347"], "частичный PUT не сбрасывает роли");
  assert.equal(partialMusic.value.leaveAfterSeconds, 900, "частичный PUT не сбрасывает таймаут");
  assert.equal(parseMusicInput({ ...musicDefaults, voiceChannelIds: ["123456789012345", "123456789012345"] }, musicDefaults).ok, false);
  assert.equal(parseMusicInput({ ...musicDefaults, leaveAfterSeconds: "60" }, musicDefaults).ok, false, "строка вместо числа отклоняется");
  assert.equal(parseMusicInput({ ...musicDefaults, leaveAfterSeconds: 5 }, musicDefaults).ok, false, "значение ниже минимума отклоняется");
  assert.equal(parseMusicInput({ ...musicDefaults, leaveAfterSeconds: 0 }, musicDefaults).ok, true, "0 отключает автовыход");
  assert.equal(parseLevelsInput({ settings: levelDefaultsDto, rewards: [] }).ok, true);
  assert.equal(parseLevelsInput({ settings: { ...levelDefaultsDto, xpPerMessage: -1 }, rewards: [] }).ok, false);
  assert.equal(parseWelcomeInput({ ...welcomeDefaults }).ok, true);
  assert.equal(parseWelcomeInput({ ...welcomeDefaults, message: 1 }).ok, false);
  assert.equal(parseWelcomeInput({ ...welcomeDefaults, enabled: false, channelId: 0 as never }).ok, false, "falsy не-строка не должна считаться пустым каналом");
  assert.equal(parseTempchannelsInput({ presets: [{ name: "Room", triggerChannelIds: ["123456789012345"], config: {} }] }).ok, true);
  assert.equal(parseTempchannelsInput({ presets: [{ name: "", triggerChannelIds: [], config: {} }] }).ok, false);
  assert.equal(parseTempchannelsInput({ presets: [{ name: "Room", triggerChannelIds: ["123456789012345", "bad"], config: {} }] }).ok, false, "невалидный канал-триггер отклоняется");
  assert.equal(parseTempchannelsInput({ presets: [
    { name: "Room A", triggerChannelIds: ["123456789012345"], config: {} },
    { name: "Room B", triggerChannelIds: ["123456789012345"], config: {} },
  ] }).ok, false, "канал-триггер не может повторяться в разных шаблонах");
  assert.equal(welcomeValues({ name: "U", server: "S", count: 1, avatar: "a", serverIcon: "https://cdn.example/icon.png" }).serverIcon, "https://cdn.example/icon.png");
  assert.equal(parseAppealReviewInput({ action: "approved", comment: " ok " }).ok, true);
  assert.equal(parseAppealReviewInput({ action: "deleted" }).ok, false);
  assert.equal(parseAppealListQuery(new URL("https://example.test/api?status=unknown"), "g1").ok, false);
  assert.equal(parseAppealListQuery(new URL("https://example.test/api?status=approved"), "g1").ok, true);
});

test("role panel form model groups rows and restores sendings", () => {
  const rows = [
    { id: 1, channelId: "c1", messageId: "m1", title: "Panel", style: "buttons", roleLimit: 0, roleMode: "toggle", notifyEnabled: true, notifyTemplate: null, roleId: "r1", label: "One", emoji: "✅", buttonColor: "primary" },
    { id: 1, channelId: "c1", messageId: "m1", title: "Panel", style: "buttons", roleLimit: 0, roleMode: "toggle", notifyEnabled: true, notifyTemplate: null, roleId: "r2", label: null, emoji: null, buttonColor: "danger" },
    { id: 2, channelId: null, messageId: null, title: null, style: "weird", roleLimit: 1, roleMode: "bad", notifyEnabled: false, notifyTemplate: null, roleId: null, label: null, emoji: null, buttonColor: null },
  ];
  const panels = groupRolePanels(rows);
  assert.equal(panels.length, 2);
  assert.equal(panels[0]?.options.length, 2);
  assert.equal(panels[1]?.style, "buttons");
  assert.equal(panels[1]?.roleMode, "toggle");
  assert.equal(rolePanelFormFromSaved(panels[0]!, [{ id: 9, channelId: "c1", messageId: "m1" }]).sendingId, "9");
  assert.equal(rolePanelFormFromSaved(panels[1]!, []).sendingId, "");
  assert.equal(emptyRolePanelForm().options.length, 1);
});

test("rolePanelFormFromDraft восстанавливает черновик и чинит повреждённые поля", () => {
  const restored = rolePanelFormFromDraft({
    panelId: 7,
    sendingId: "12",
    options: [{ roleId: "123456789012345", label: "Роль", emoji: "✅", buttonColor: "danger" }, { roleId: "", label: "skip" }, null],
    style: "select",
    limit: 3,
    mode: "add",
    notify: false,
    template: "Привет",
  });
  assert.equal(restored?.panelId, 7);
  assert.equal(restored?.options.length, 1);
  assert.equal(restored?.style, "select");
  assert.equal(restored?.notify, false);
  assert.equal(restored?.template, "Привет");
  const broken = rolePanelFormFromDraft({ style: "weird", mode: "bad", options: "nope", template: 42 });
  assert.equal(broken?.style, "buttons");
  assert.equal(broken?.mode, "toggle");
  assert.equal(broken?.options.length, 1);
  assert.equal(broken?.panelId, undefined);
  assert.equal(broken?.notify, true);
});

test("field schema: общие правила полей собирают валидный объект и объясняют ошибки", () => {
  const schema = {
    enabled: field.boolean("bad boolean"),
    count: field.integer(1, 3, "bad count"),
    name: field.string(4, "bad string"),
    mode: field.enumOf(["a", "b"] as const, "bad enum"),
    channelId: field.snowflakeOrNull("bad channel", true),
    ids: field.snowflakeList({
      missingAsEmpty: true,
      maxItems: 2,
      arrayError: "bad list",
      itemError: "bad item",
      maxError: "too many",
    }),
    nested: field.object({ level: field.integer(1, 2, "bad level") }, "bad nested"),
  };
  const valid = parseSchema({
    enabled: true,
    count: 2,
    name: "test",
    mode: "a",
    ids: ["123456789012345", "123456789012345"],
    nested: { level: 1 },
  }, schema, "not an object");
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.enabled, true);
    assert.equal(valid.value.channelId, null);
    assert.deepEqual(valid.value.ids, ["123456789012345"]);
  }
  assert.equal(parseSchema([], schema, "not an object").ok, false);
  assert.equal(parseSchema({ count: 0 }, schema, "not an object").ok, false);
  assert.equal(parseSchema({ count: 2, name: "test", mode: "c" }, schema, "not an object").ok, false);
  assert.equal(parseSchema({ count: 2, name: "test", mode: "a", ids: ["1", "2", "3"] }, schema, "not an object").ok, false);
  assert.equal(parseSchema({ count: 2, name: "test", mode: "a", ids: ["bad"] }, schema, "not an object").ok, false);
  assert.equal(parseSchema({ count: 2, name: "test", mode: "a", ids: [], nested: {} }, schema, "not an object").ok, false);
});

test("parseSchema contract outputs preserve all fields", () => {
  const music = parseMusicInput({
    commandChannelId: "123456789012345678",
    voiceChannelIds: ["223456789012345678"],
    allowedRoleIds: ["323456789012345678"],
    leaveAfterSeconds: 0,
    playlistsEnabled: false,
    playlistRoleIds: ["423456789012345678"],
  }, musicDefaults);
  assert.equal(music.ok, true);
  if (music.ok) assert.equal(Object.keys(music.value).length, 6);

  const levels = parseLevelsInput({ settings: levelDefaultsDto, rewards: [{ level: 2, roleId: "523456789012345678" }] });
  assert.equal(levels.ok, true);
  if (levels.ok) {
    assert.equal(levels.value.settings.enabled, levelDefaultsDto.enabled);
    assert.equal(levels.value.rewards[0]?.level, 2);
  }

  const welcome = parseWelcomeInput({
    ...welcomeDefaults,
    channelId: "623456789012345678",
    goodbyeChannelId: null,
  });
  assert.equal(welcome.ok, true);
  if (welcome.ok) {
    assert.equal(welcome.value.channelId, "623456789012345678");
    assert.equal(welcome.value.backgroundPath, null);
  }
});

test("appeal DTO нормализует старые пустые причины наказания", () => {
  const base = { id: 1, number: 2, guild_id: "3", user_id: "4", punishment_id: 5, type: "timeout", reason: "r", moderator_comment: null, status: "pending" as const, created_at: 6, updated_at: 7, reviewed_by: null, reviewed_at: null, punishment_created_at: 8 };
  assert.equal(toAppeal({ ...base, punishment_reason: "—" }).punishmentReason, null);
  assert.equal(toAppeal({ ...base, punishment_reason: "  " }).punishmentReason, null);
  assert.equal(toAppeal({ ...base, punishment_reason: "реальная причина" }).punishmentReason, "реальная причина");
});
