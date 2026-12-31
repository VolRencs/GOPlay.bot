import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { useTempDb } from "./helpers.ts";

useTempDb("goplay-pure-");

const { isMissingDiscordResource, parseCustomId, replyEphemeral } = await import("../src/lib/errors.ts");
const { isSnowflake } = await import("../src/lib/ids.ts");
const { safeJson, stableJson } = await import("../src/lib/json.ts");
const { extractFilenames, embedUploadPrefix } = await import("../src/lib/uploads.ts");
const { clampNumber } = await import("../src/lib/constants.ts");
const { displayReason, parsePagination, storedReason } = await import("../src/lib/format.ts");
const { DEFAULT_SETTINGS, tempConfigFromJson, tempConfigFromValue } = await import("../src/contracts/tempchannels.ts");
const { db, withTransaction } = await import("../src/db/database.ts");

test("isMissingDiscordResource различает коды и источники", () => {
  assert.equal(isMissingDiscordResource({ code: 10008 }), true);
  assert.equal(isMissingDiscordResource({ rawError: { code: 10003 } }), true);
  assert.equal(isMissingDiscordResource({ status: 404 }), true);
  assert.equal(isMissingDiscordResource({ code: 50013 }), false);
  assert.equal(isMissingDiscordResource({ status: 502 }), false);
  assert.equal(isMissingDiscordResource(new Error("network")), false);
  assert.equal(isMissingDiscordResource(null), false);
  assert.equal(isMissingDiscordResource({ code: 10008 }, "channel"), false);
  assert.equal(isMissingDiscordResource({ code: 10003 }, "channel"), true);
  assert.equal(isMissingDiscordResource({ code: 10007 }, "member"), true);
  assert.equal(isMissingDiscordResource({ code: 10003 }, "member"), false);
  assert.equal(isMissingDiscordResource({ code: 10007 }), true);
});

test("safeJson: битый JSON и null не ломают тип", () => {
  assert.deepEqual(safeJson("null", {}), {});
  assert.deepEqual(safeJson("null", []), []);
  assert.deepEqual(safeJson("{bad", { ok: true }), { ok: true });
  assert.deepEqual(safeJson('{"a":1}', {}), { a: 1 });
  assert.equal(safeJson("42", 0), 42);
});

test("withTransaction отклоняет async-колбэк и не оставляет открытую транзакцию", () => {
  assert.throws(() => withTransaction(async () => {}), /synchronous/);
  assert.doesNotThrow(() => withTransaction(() => {}));
});

test("isSnowflake держит границы длины и не принимает не-строки", () => {
  for (const bad of ["", "1234567890123", "123456789012345678901234", "12abc", ".."]) assert.equal(isSnowflake(bad), false, bad);
  assert.equal(isSnowflake("123456789012345"), true);
  assert.equal(isSnowflake("1234567890123456789012"), true);
  assert.equal(isSnowflake(123456789012345), false);
  assert.equal(isSnowflake(["123456789012345"]), false);
  assert.equal(isSnowflake({ toString: () => "123456789012345" }), false);
});

test("extractFilenames не выпускает пути за пределы каталога гильдии", () => {
  const prefix = embedUploadPrefix("123");
  assert.deepEqual(extractFilenames(prefix, [`${prefix}pic.png`, `${prefix}../secret.png`, "/etc/passwd", `${prefix}a/b.png`, null]), ["pic.png"]);
});

test("i18n: у каждой строки словарей есть непустые ru и en", async () => {
  const module = await import("../src/lib/i18n.ts") as Record<string, unknown>;
  let checked = 0;
  for (const [name, value] of Object.entries(module)) {
    if (typeof value !== "function" || !("messages" in value)) continue;
    checked++;
    const messages = (value as { messages: Record<string, { ru?: unknown; en?: unknown }> }).messages;
    assert.ok(Object.keys(messages).length > 0, `${name} пуст`);
    for (const [key, entry] of Object.entries(messages)) {
      assert.ok(typeof entry.ru === "string" && entry.ru.trim(), `${name}.${key} без ru`);
      assert.ok(typeof entry.en === "string" && entry.en.trim(), `${name}.${key} без en`);
    }
  }
  assert.ok(checked > 0, "Не найдено ни одного переводчика с messages");
});

test("parsePagination ограничивает limit и offset", () => {
  assert.deepEqual(parsePagination(new URLSearchParams()), { limit: 50, offset: 0 });
  assert.deepEqual(parsePagination(new URLSearchParams("limit=500&offset=10000001")), { limit: 200, offset: 10_000_000 });
  assert.deepEqual(parsePagination(new URLSearchParams("limit=-1&offset=-5")), { limit: 50, offset: 0 });
});

test("import boundaries: слои не нарушают правила", () => {
  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|svelte)$/.test(entry.name)) sources.push(path);
    }
  };
  walk(join(import.meta.dirname, "../src"));
  const runtimeImports = (source: string): string[] => {
    const found: string[] = [];
    const lines = source.split("\n");
    for (let index = 0; index < lines.length; index++) {
      let line = lines[index]!;
      if (!/^\s*import\b/.test(line) || /^\s*import\s+type\b/.test(line)) continue;
      while (!/from\s+["'][^"']+["']/.test(line) && !/^\s*import\s+["'][^"']+["']/.test(line) && index + 1 < lines.length) line += "\n" + lines[++index]!;
      const match = line.match(/from\s+["']([^"']+)["']/) ?? line.match(/^\s*import\s+["']([^"']+)["']/);
      if (match) found.push(match[1]!);
    }
    for (const match of source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) found.push(match[1]!);
    return found;
  };
  const root = join(import.meta.dirname, "../src");
  for (const file of sources) {
    const relative = file.slice(root.length + 1).replaceAll("\\", "/");
    const imports = runtimeImports(readFileSync(file, "utf8"));
    const forbidden = (patterns: RegExp[]) => imports.filter(spec => patterns.some(pattern => pattern.test(spec)));
    if (relative.startsWith("contracts/")) {
      const bad = forbidden([/^node:/, /^#db\//, /^#settings\//, /^#components\//, /^\$app\//, /^@sveltejs\//, /(?:^|\/)bot\//]);
      assert.deepEqual(bad, [], `${relative} нарушает границу contracts: ${bad.join(", ")}`);
    }
    if (relative.startsWith("bot/")) {
      const bad = forbidden([/^svelte(?:\/|$)/, /^@sveltejs\//, /^\$app\//, /^#components\//, /(?:^|\/)components\//]);
      assert.deepEqual(bad, [], `${relative} нарушает границу bot: ${bad.join(", ")}`);
    }
    if (relative.startsWith("routes/")) {
      const bad = forbidden([/(?:^|\/)bot\//, /^#db\//, /(?:^|\/)db\//]);
      assert.deepEqual(bad, [], `${relative} нарушает границу routes: ${bad.join(", ")}`);
    }
    if (relative.startsWith("components/")) {
      const bad = forbidden([/^node:/, /^#db\//, /^#settings\//, /(?:^|\/)bot\//, /^#lib\/(auth|guild-access|player|uploads|welcome-render|logger)\.ts$/]);
      assert.deepEqual(bad, [], `${relative} нарушает границу components: ${bad.join(", ")}`);
    }
    if (relative.startsWith("lib/") || relative.startsWith("settings/")) {
      const bad = forbidden([/(?:^|\/)bot\//]);
      assert.deepEqual(bad, [], `${relative} нарушает границу server-lib: ${bad.join(", ")}`);
    }
  }
});

test("schema: создаёт прикладные таблицы и не содержит устаревших колонок", () => {
  const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(row => row.name));
  for (const name of ["guilds", "welcome_settings", "automod_rules", "automod_events", "guild_security_settings", "embeds", "message_cache", "music_sessions", "level_settings", "member_levels", "level_rewards", "events", "appeals", "guild_settings_version", "achievement_settings", "member_achievement_counters", "member_achievements", "user_unlocked_cards"]) {
    assert.ok(tables.has(name), name);
  }
  assert.equal(tables.has("guild_achievement_overrides"), false);
  const columns = (table: string) => (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map(row => row.name);
  assert.ok(columns("dashboard_audit").includes("actor_account_id"));
  assert.ok(columns("user_preferences").includes("rank_card"));
  assert.ok(!columns("guilds").includes("icon"));
  assert.ok(!columns("guilds").includes("updated_at"));
  assert.ok(!columns("message_cache").includes("channel_id"));
  assert.ok(!columns("music_sessions").includes("updated_at"));
  for (const [table, column] of [
    ["welcome_settings", "updated_at"], ["autorole_settings", "updated_at"],
    ["logging_settings", "updated_at"], ["dashboard_audit", "user_id"],
    ["temp_channel_presets", "updated_at"], ["level_settings", "updated_at"],
    ["member_levels", "updated_at"], ["guild_security_settings", "updated_at"],
    ["moderation_actions", "moderator_id"], ["automod_rules", "id"],
    ["automod_rules", "synced_at"], ["automod_events", "id"],
    ["automod_events", "channel_id"], ["automod_events", "detail"],
    ["self_role_options", "id"], ["temp_channels", "id"],
  ] as const) {
    assert.ok(!columns(table).includes(column), `${table}.${column}`);
  }
  const migrations = (db.prepare("SELECT name FROM _migrations").all() as { name: string }[]).map(row => row.name);
  const expectedMigrations = readdirSync(join(import.meta.dirname, "../src/db/migrations"))
    .filter(file => /^\d+_.+\.sql$/.test(file))
    .sort();
  assert.deepEqual(migrations, expectedMigrations);
});

test("stableJson сохраняет порядок массивов, но сортирует ключи объектов", () => {
  assert.notEqual(stableJson(["a", "b"]), stableJson(["b", "a"]));
  assert.equal(stableJson(["a", "b"], true), stableJson(["b", "a"], true));
  assert.equal(stableJson({ b: 1, a: [2, 1] }), stableJson({ a: [2, 1], b: 1 }));
});

test("tempConfigFromJson: снимок настроек читается и пустой объект считается отсутствующим", () => {
  assert.equal(tempConfigFromJson("{}"), null);
  const config = tempConfigFromJson(JSON.stringify({ category_id: null, name_template: "Room", user_limit: 5, can_rename: 0, can_manage_access: 1, can_close: true }));
  assert.deepEqual(config, { category_id: null, name_template: "Room", user_limit: 5, can_rename: 0, can_manage_access: 1, can_close: 1 });
  assert.equal(tempConfigFromJson("broken"), null);
  assert.deepEqual(tempConfigFromValue({ category_id: "123456789012345", name_template: "  Room  ", user_limit: 150, can_rename: 0 }), {
    category_id: "123456789012345", name_template: "Room", user_limit: 99, can_rename: 0, can_manage_access: 1, can_close: 1,
  });
  assert.deepEqual(tempConfigFromValue({ categoryId: "123456789012345", nameTemplate: "Room" }), {
    category_id: null, name_template: DEFAULT_SETTINGS.name_template, user_limit: 0, can_rename: 1, can_manage_access: 1, can_close: 1,
  });
});

test("clampNumber: кламп, fallback и режимы округления/целочисленности", () => {
  assert.equal(clampNumber(150, 0, 0, 100), 100);
  assert.equal(clampNumber(-5, 0, 0, 100), 0);
  assert.equal(clampNumber("abc", 7, 0, 100), 7);
  assert.equal(clampNumber(undefined, 3, 0, 10), 3);
  assert.equal(clampNumber(null, 3, 0, 10), 3);
  assert.equal(clampNumber("", 3, 0, 10), 3);
  assert.equal(clampNumber(4.6, 0, 0, 10, "round"), 5);
  assert.equal(clampNumber(4.6, 7, 0, 10, "integer"), 7);
  assert.equal(clampNumber(4, 7, 0, 10, "integer"), 4);
});

test("parseCustomId разбирает составные идентификаторы по префиксу", () => {
  assert.deepEqual(parseCustomId("event:join:123", "event:"), ["join", "123"]);
  assert.equal(parseCustomId("event:join:123", "role:"), null);
});

test("replyEphemeral отвечает и глотает ошибки Discord", async () => {
  let received: { content: string; flags: number } | null = null;
  const reply = async (opts: { content: string; flags: number }) => { received = opts; return {}; };
  await replyEphemeral({ reply } as never, "Готово");
  assert.deepEqual(received, { content: "Готово", flags: 64 });
  const failing = { reply: async () => { throw new Error("expired"); } };
  await assert.doesNotReject(() => replyEphemeral(failing as never, "Готово"));
});

test("reason helpers не сохраняют и не показывают пустую заглушку", () => {
  assert.equal(storedReason(null), null);
  assert.equal(storedReason("   "), null);
  assert.equal(storedReason("—"), null);
  assert.equal(storedReason("  причина  "), "причина");
  assert.equal(displayReason("—", "причина не указана"), "причина не указана");
  assert.equal(displayReason("  причина  "), "причина");
});
