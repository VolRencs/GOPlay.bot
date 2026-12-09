import { test } from "node:test";
import assert from "node:assert/strict";
import { useTempDb } from "./helpers.ts";

useTempDb("goplay-automod-db-");

const { seedGuilds } = await import("./helpers.ts");
const { saveAutomodSettings, getAutomodSettings, saveAutomodRule, getAutomodRules, getNativeRules, markNativeSynced, markNativeSyncError, recordAutomodEvent, countRecentAutomodPunishments, pruneAutomodEvents } = await import("../src/db/automod.ts");
const { db } = await import("../src/db/database.ts");
const { defaultSettings, defaultRule, ruleInput } = await import("../src/lib/automod/rules.ts");

await seedGuilds(["g1"]);

test("automod settings: defaults, save and read", () => {
  assert.deepEqual(getAutomodSettings("g1"), defaultSettings());
  saveAutomodSettings("g1", { ...defaultSettings(), exemptRoleIds: ["123456789012345"], exemptChannelIds: ["123456789012346"], trapChannelId: "123456789012347", alertChannelId: "123456789012348" });
  const stored = getAutomodSettings("g1");
  assert.deepEqual(stored.exemptRoleIds, ["123456789012345"]);
  assert.equal(stored.trapChannelId, "123456789012347");
});

test("automod rules: bot and native roundtrip, sync state", () => {
  const caps = ruleInput(defaultRule("caps"));
  saveAutomodRule("g1", { ...caps, enabled: true, config: { minLetters: 5, percent: 60 } });
  const bot = getAutomodRules("g1").find(rule => rule.kind === "caps");
  assert.equal(bot?.enabled, true);
  assert.equal(bot?.syncState, "synced");
  const keywords = ruleInput(defaultRule("keywords"));
  saveAutomodRule("g1", { ...keywords, enabled: true, config: { keywords: ["*bad*"], regex: [], allowList: [] } });
  const native = getNativeRules("g1").find(rule => rule.kind === "keywords");
  assert.equal(native?.syncState, "pending");
  markNativeSynced("g1", "keywords", "123456789012349", native!.updatedAt);
  const synced = getNativeRules("g1").find(rule => rule.kind === "keywords");
  assert.equal(synced?.syncState, "synced");
  assert.equal(synced?.externalId, "123456789012349");
  const beforeError = getNativeRules("g1").find(rule => rule.kind === "keywords")!;
  markNativeSyncError("g1", "keywords", "boom", beforeError.updatedAt);
  assert.equal(getNativeRules("g1").find(rule => rule.kind === "keywords")?.syncState, "error");
});

const eventCount = (guildId: string): number =>
  (db.prepare("SELECT COUNT(*) AS count FROM automod_events WHERE guild_id=?").get(guildId) as { count: number }).count;

test("automod events: insert, count and prune", () => {
  const now = Date.now();
  recordAutomodEvent({ guildId: "g1", engine: "discord", ruleKind: "keywords", userId: "u1", channelId: "c1", messageId: "m1", action: "timeout", matchedKeyword: "bad", detail: null, createdAt: now });
  recordAutomodEvent({ guildId: "g1", engine: "bot", ruleKind: "flood", userId: "u1", channelId: "c1", messageId: "m2", action: "none", matchedKeyword: null, detail: "Сообщений: 5", createdAt: now });
  assert.equal(eventCount("g1"), 2);
  assert.equal(countRecentAutomodPunishments("g1", "u1", now - 1_000), 1);
  pruneAutomodEvents(now + 1);
  assert.equal(eventCount("g1"), 0);
});

test("automod events: foreign guild cascade", () => {
  recordAutomodEvent({ guildId: "g1", engine: "bot", ruleKind: "flood", userId: "u2", channelId: null, messageId: null, action: "warn", matchedKeyword: null, detail: null, createdAt: Date.now() });
  db.prepare("DELETE FROM guilds WHERE id=?").run("g1");
  assert.equal(eventCount("g1"), 0);
});

test("automod sync: stale result does not overwrite a newer pending rule", async () => {
  await seedGuilds(["g1"]);
  const keywords = ruleInput(defaultRule("keywords"));
  saveAutomodRule("g1", { ...keywords, enabled: true, config: { keywords: ["*new*"], regex: [], allowList: [] } });
  const current = getNativeRules("g1").find(rule => rule.kind === "keywords")!;
  markNativeSynced("g1", "keywords", "stale", current.updatedAt - 1);
  assert.equal(getNativeRules("g1").find(rule => rule.kind === "keywords")?.syncState, "pending");
  markNativeSynced("g1", "keywords", "fresh", current.updatedAt);
  assert.equal(getNativeRules("g1").find(rule => rule.kind === "keywords")?.syncState, "synced");
});
