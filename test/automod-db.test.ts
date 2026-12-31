import { test } from "node:test";
import assert from "node:assert/strict";
import { seedGuilds, useTempDb } from "./helpers.ts";

useTempDb("goplay-automod-db-");

const { saveAutomodSettings, getAutomodSettings, saveAutomodRule, getAutomodRules, getNativeRules, markNativeSynced, markNativeSyncError, retryNativeGuildIds, recordAutomodEvent, countRecentAutomodPunishments, pruneAutomodEvents } = await import("../src/lib/automod/repository.ts");
const { db } = await import("../src/db/database.ts");
const { defaultSettings, defaultRule, ruleInput } = await import("../src/lib/automod/rules.ts");
const { NATIVE_SYNC_ERROR } = await import("../src/lib/automod/native.ts");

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
  recordAutomodEvent({ guildId: "g1", engine: "discord", ruleKind: "keywords", userId: "u1", action: "timeout", createdAt: now });
  recordAutomodEvent({ guildId: "g1", engine: "bot", ruleKind: "flood", userId: "u1", action: "none", createdAt: now });
  assert.equal(eventCount("g1"), 2);
  assert.equal(countRecentAutomodPunishments("g1", "u1", now - 1_000), 1);
  pruneAutomodEvents(now + 1);
  assert.equal(eventCount("g1"), 0);
});

test("automod events: foreign guild cascade", () => {
  recordAutomodEvent({ guildId: "g1", engine: "bot", ruleKind: "flood", userId: "u2", action: "warn", createdAt: Date.now() });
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

test("automod service: валидация, unchanged, запись правила и аудит", async () => {
  const { automodSnapshot, updateAutomod } = await import("../src/lib/automod/service.ts");
  const { getAutomodRule } = await import("../src/lib/automod/repository.ts");
  await seedGuilds(["g-svc"]);
  const actor = { id: "u1", name: "Тестер" };
  const version = () => (db.prepare("SELECT version FROM guild_settings_version WHERE guild_id='g-svc'").get() as { version: number } | undefined)?.version ?? 0;
  const audits = () => (db.prepare("SELECT COUNT(*) AS n FROM dashboard_audit WHERE guild_id='g-svc'").get() as { n: number }).n;

  await assert.rejects(updateAutomod("g-svc", actor, { scope: "unknown" }), /Неизвестная область/);
  await assert.rejects(updateAutomod("g-svc", actor, { scope: "rule", rule: { kind: "caps", engine: "discord" } }), /Движок правила/);
  const unchanged = await updateAutomod("g-svc", actor, { scope: "settings", settings: { exemptRoleIds: [], exemptChannelIds: [], trapChannelId: null, alertChannelId: null } });
  assert.deepEqual(unchanged, { ok: true, unchanged: true });
  assert.equal(version(), 0);

  const caps = {
    kind: "caps", engine: "bot", enabled: true,
    config: { minLetters: 5, percent: 75 },
    punishment: "warn", timeoutSeconds: 600, escalation: false,
  };
  const saved = await updateAutomod("g-svc", actor, { scope: "rule", rule: caps });
  assert.deepEqual(saved, { ok: true, syncState: "synced" });
  assert.equal(getAutomodRule("g-svc", "bot", "caps")?.enabled, true);
  assert.equal(version(), 1);
  assert.equal(audits(), 1);

  const again = await updateAutomod("g-svc", actor, { scope: "rule", rule: caps });
  assert.deepEqual(again, { ok: true, unchanged: true });
  assert.equal(version(), 1);
  assert.equal(automodSnapshot("g-svc").rules.find(rule => rule.kind === "caps")?.enabled, true);

  const native = await updateAutomod("g-svc", actor, { scope: "rule", rule: { ...caps, kind: "keywords", engine: "discord", config: { keywords: ["*bad*"], regex: [], allowList: [] } } });
  assert.deepEqual(native, { ok: true, syncState: "pending" });
  assert.equal(version(), 2);
});

test("automod sync: постоянная ошибка не попадает в повторную синхронизацию", async () => {
  await seedGuilds(["g-retry-permanent", "g-retry-temporary"]);
  const keywords = ruleInput(defaultRule("keywords"));
  for (const guildId of ["g-retry-permanent", "g-retry-temporary"]) {
    saveAutomodRule(guildId, { ...keywords, enabled: true, config: { keywords: ["*bad*"], regex: [], allowList: [] } });
    const current = getNativeRules(guildId).find(rule => rule.kind === "keywords")!;
    markNativeSyncError(guildId, "keywords", guildId === "g-retry-permanent" ? NATIVE_SYNC_ERROR.maxRules : "boom", current.updatedAt);
  }
  const retry = retryNativeGuildIds();
  assert.equal(retry.includes("g-retry-permanent"), false);
  assert.equal(retry.includes("g-retry-temporary"), true);
});
