import test from "node:test";
import assert from "node:assert/strict";
import { LOG_DEFS, LOG_GROUPS, LOG_TYPES, defaultLogCategories, logGroupEvents, type LogEvent } from "../src/lib/logging/registry.ts";
import { renderLogEvent } from "../src/lib/logging/render.ts";
import { fromDto } from "../src/contracts/logging.ts";

const context = { lang: "ru" as const, guildName: "Test Guild", guildIcon: "https://cdn.test/icon.png" };
const base: LogEvent = {
  type: "member_join",
  guildId: "g1",
  targetId: "u1",
  targetName: "User",
  targetAvatar: "https://cdn.test/avatar.png",
  actorId: "u2",
  channelId: "c1",
  messageId: "m1",
  reason: "reason",
  content: "hello",
  accountCreatedAt: 1_000,
  joinedAt: 2_000,
  memberCount: 42,
  roles: [{ id: "r1", name: "Role" }],
  at: 3_000,
};

test("logging registry covers all groups and defaults", () => {
  assert.equal(LOG_TYPES.length, 15);
  assert.equal(defaultLogCategories().member_join, true);
  for (const group of LOG_GROUPS) assert.ok(logGroupEvents(group.key).length > 0, group.key);
  for (const type of LOG_TYPES) {
    assert.ok(LOG_DEFS[type].title.ru && LOG_DEFS[type].title.en, type);
    assert.ok(Number.isInteger(LOG_DEFS[type].color), type);
  }
});

test("every log type renders a valid embed", () => {
  for (const type of LOG_TYPES) {
    const embed = renderLogEvent({ ...base, type }, context);
    assert.equal(embed.data.title, LOG_DEFS[type].title.ru, type);
    assert.equal(embed.data.color, LOG_DEFS[type].color, type);
    const json = embed.toJSON();
    for (const field of json.fields ?? []) {
      assert.ok(field.value.length <= 1024, `${type}:${field.name}`);
      assert.ok(!field.value.includes("undefined"), `${type}:${field.name}`);
    }
    assert.ok(embed.length <= 6000, type);
  }
});

test("message edit renders a diff and message delete renders content", () => {
  const edit = renderLogEvent({ type: "message_edit", guildId: "g1", targetId: "u1", channelId: "c1", messageId: "m1", before: "old line", after: "new line", at: Date.now() }, context);
  const diffField = edit.data.fields?.find(field => field.name === "Изменения");
  assert.ok(diffField?.value.includes("- old line"));
  assert.ok(diffField?.value.includes("+ new line"));
  const deleted = renderLogEvent({ type: "message_delete", guildId: "g1", targetId: "u1", channelId: "c1", messageId: "m1", content: "secret", attachments: [{ name: "a.png", url: "https://cdn.test/a.png" }], at: Date.now() }, context);
  assert.ok(deleted.data.url?.endsWith("/g1/c1/m1"));
  assert.ok(deleted.data.fields?.some(field => field.value.includes("a.png")));
});

test("timeout and automod fields are structured", () => {
  const timeout = renderLogEvent({ type: "member_timeout", guildId: "g1", targetId: "u1", timeoutSeconds: 600, expiresAt: Date.now() + 600_000, at: Date.now() }, context);
  assert.ok(timeout.data.fields?.some(field => field.name === "Тайм-аут" && field.value.includes("10 мин")));
  const automod = renderLogEvent({ type: "automod", guildId: "g1", targetId: "u1", channelId: "c1", automodRule: "Свои слова", automodSource: "discord", automodAction: "Предупреждение", automodKeyword: "bad", content: "bad text", automodDeleted: 1, at: Date.now() }, context);
  assert.ok(automod.data.fields?.some(field => field.name === "Правило" && field.value === "Свои слова"));
  assert.ok(automod.data.fields?.some(field => field.name === "Источник" && field.value === "Discord AutoMod"));
});

test("logging DTO fills missing categories from defaults", () => {
  const dto = fromDto({ channelId: null });
  assert.equal(dto.categories.member_join, true);
  assert.equal(dto.categories.automod, true);
  assert.equal(Object.keys(dto.categories).length, 15);
  assert.equal(fromDto({ categories: { member_join: false } as Partial<Record<(typeof LOG_TYPES)[number], boolean>> }).categories.member_join, false);
});
