import assert from "node:assert/strict";
import { test } from "node:test";
import { useTempDb, withToken } from "./helpers.ts";

useTempDb("goplay-settings-cache-");

const { db, withTransaction } = await import("../src/db/database.ts");
const { createGuildSettingsCache, bumpSettingsVersion } = await import("../src/lib/settings-cache.ts");

test("guild settings cache invalidates after a settings version bump", () => {
  db.prepare("INSERT INTO guilds(id,name) VALUES('g1','G')").run();
  let loads = 0;
  let value = "first";
  const cache = createGuildSettingsCache(() => {
    loads++;
    return value;
  });

  assert.equal(cache.get("g1"), "first");
  assert.equal(cache.get("g1"), "first");
  assert.equal(loads, 1);

  value = "second";
  bumpSettingsVersion("g1");
  assert.equal(cache.get("g1"), "second");
  assert.equal(loads, 2);

  cache.deleteGuild("g1");
  assert.equal(cache.get("g1"), "second");
  assert.equal(loads, 3);
});

test("rolled-back settings write does not poison the version cache", () => {
  db.prepare("INSERT INTO guilds(id,name) VALUES('g2','G')").run();
  let value = "before";
  const cache = createGuildSettingsCache(() => value);
  assert.equal(cache.get("g2"), "before");

  assert.throws(() => withTransaction(() => {
    value = "rolled-back";
    bumpSettingsVersion("g2");
    throw new Error("audit failed");
  }), /audit failed/);

  assert.equal(cache.get("g2"), "before");
});

test("commitGuildChange откатывает запись и bump при ошибке после записи", async () => {
  const { commitGuildChange } = await import("../src/lib/dashboard-audit.ts");
  db.prepare("INSERT INTO guilds(id,name,lang) VALUES('g-tx','G','ru')").run();
  assert.throws(() => commitGuildChange("g-tx", () => {
    db.prepare("UPDATE guilds SET lang='en' WHERE id='g-tx'").run();
  }, () => { throw new Error("audit failed"); }), /audit failed/);
  const row = db.prepare("SELECT lang FROM guilds WHERE id='g-tx'").get() as { lang: string };
  assert.equal(row.lang, "ru");
  assert.equal(db.prepare("SELECT version FROM guild_settings_version WHERE guild_id='g-tx'").get(), undefined);
  commitGuildChange("g-tx", () => {
    db.prepare("UPDATE guilds SET lang='en' WHERE id='g-tx'").run();
  });
  assert.equal((db.prepare("SELECT lang FROM guilds WHERE id='g-tx'").get() as { lang: string }).lang, "en");
  assert.equal((db.prepare("SELECT version FROM guild_settings_version WHERE guild_id='g-tx'").get() as { version: number }).version, 1);
});

test("handleSettingsPut: validation, unchanged, bump, audit и rollback", async () => {
  const { handleSettingsPut } = await import("../src/lib/settings-route.ts");
  const { SETTINGS_SECTIONS, langState } = await import("../src/settings/index.ts");
  db.prepare("INSERT OR IGNORE INTO guilds(id,name,lang) VALUES('g-put','G','ru')").run();
  db.prepare("DELETE FROM dashboard_audit WHERE guild_id='g-put'").run();
  const actor = { guildId: "g-put", user: { id: "user-1", name: "Тестовый модератор" } };
  const request = (body: unknown) => new Request("https://app.test/api/guilds/g-put/lang", {
    method: "PUT",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
  const version = () => (db.prepare("SELECT version FROM guild_settings_version WHERE guild_id='g-put'").get() as { version: number } | undefined)?.version ?? 0;
  const audits = () => (db.prepare("SELECT COUNT(*) AS n FROM dashboard_audit WHERE guild_id='g-put'").get() as { n: number }).n;

  const invalid = await handleSettingsPut(SETTINGS_SECTIONS.lang, request({ lang: "fr" }), actor);
  assert.equal(invalid.status, 400);
  assert.equal(langState("g-put").state, "ru");
  assert.equal(version(), 0);

  const updated = await handleSettingsPut(SETTINGS_SECTIONS.lang, request({ lang: "en" }), actor);
  assert.equal(updated.status, 200);
  assert.deepEqual(await updated.json(), { ok: true });
  assert.equal(langState("g-put").state, "en");
  assert.equal(version(), 1);
  assert.equal(audits(), 1);

  const unchanged = await handleSettingsPut(SETTINGS_SECTIONS.lang, request({ lang: "en" }), actor);
  assert.deepEqual(await unchanged.json(), { ok: true, unchanged: true });
  assert.equal(version(), 1);
  assert.equal(audits(), 1);

  const failing = {
    ...SETTINGS_SECTIONS.lang,
    save: (guildId: string, lang: "ru" | "en") => {
      SETTINGS_SECTIONS.lang.save(guildId, lang);
      throw new Error("save failed");
    },
  };
  await assert.rejects(handleSettingsPut(failing, request({ lang: "ru" }), actor), /save failed/);
  assert.equal(langState("g-put").state, "en");
  assert.equal(version(), 1);
  assert.equal(audits(), 1);
});

test("welcome-service: очистка фона, валидация загрузки и аудит", async () => {
  const { seedGuilds } = await import("./helpers.ts");
  const { welcomeQueries } = await import("../src/db/statements.ts");
  const { clearWelcomeBackground, uploadWelcomeBackground } = await import("../src/lib/welcome-service.ts");
  const { welcomeState } = await import("../src/settings/index.ts");
  const { fromDto, welcomeDefaults } = await import("../src/contracts/welcome.ts");
  await seedGuilds(["g-welcome"]);
  const actor = { id: "u-welcome", name: "Тестер" };
  welcomeQueries.backgroundUpsert.run({ ...fromDto({ ...welcomeDefaults, imageEnabled: true }), guild_id: "g-welcome", background_path: "/uploads/welcome/123456789012345678-welcome-1700000000000-abcd1234.png" });
  assert.ok(welcomeState("g-welcome").state.backgroundPath);
  const cleared = await clearWelcomeBackground("g-welcome", actor);
  assert.equal(cleared.ok, true);
  assert.equal(welcomeState("g-welcome").state.backgroundPath, null);
  const version = db.prepare("SELECT version FROM guild_settings_version WHERE guild_id='g-welcome'").get() as { version: number };
  assert.equal(version.version, 1);
  const audit = db.prepare("SELECT summary FROM dashboard_audit WHERE guild_id='g-welcome' ORDER BY id DESC LIMIT 1").get() as { summary: string };
  assert.match(audit.summary, /Удалён фон/);
  await assert.rejects(
    uploadWelcomeBackground("g-welcome", actor, new File(["text"], "a.txt", { type: "text/plain" })),
    (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 400,
  );
});

test("embeds service: сохранение шаблона, обновление, удаление и ошибки", async () => {
  const { seedGuilds } = await import("./helpers.ts");
  const { deleteEmbed, getEmbeds, saveEmbed, verifyEmbedSendings } = await import("../src/lib/embeds.ts");
  await seedGuilds(["g-embed"]);
  const actor = { id: "u-embed", name: "Тестер" };
  assert.deepEqual(getEmbeds("g-embed"), { embeds: [], sendings: [] });
  await assert.rejects(saveEmbed("g-embed", actor, null, { name: "X", saveOnly: true } as never), /Некорректные данные/);
  await assert.rejects(saveEmbed("g-embed", actor, null, { name: "", saveOnly: true, payload: {} }), /Укажите название/);
  await assert.rejects(saveEmbed("g-embed", actor, null, { name: "X", saveOnly: true, mode: "text", payload: { description: "x".repeat(2001) } }), /2000/);

  const created = await saveEmbed("g-embed", actor, null, { name: "Первый", saveOnly: true, payload: { title: "Привет" } });
  assert.equal(created.ok, true);
  assert.ok(created.id && created.id > 0);
  assert.equal(created.payload.title, "Привет");
  const list = getEmbeds("g-embed");
  assert.equal(list.embeds.length, 1);
  assert.equal(list.embeds[0]?.name, "Первый");
  assert.equal((db.prepare("SELECT version FROM guild_settings_version WHERE guild_id='g-embed'").get() as { version: number }).version, 1);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM dashboard_audit WHERE guild_id='g-embed'").get() as { n: number }).n, 1);

  const updated = await saveEmbed("g-embed", actor, null, { id: created.id, name: "Второй", saveOnly: true, payload: { title: "Новое" } });
  assert.equal(updated.id, created.id);
  assert.equal(getEmbeds("g-embed").embeds[0]?.name, "Второй");
  assert.equal((db.prepare("SELECT version FROM guild_settings_version WHERE guild_id='g-embed'").get() as { version: number }).version, 2);

  await assert.rejects(deleteEmbed("g-embed", actor, new URLSearchParams("id=bad")), /Некорректный идентификатор/);
  await assert.rejects(deleteEmbed("g-embed", actor, new URLSearchParams("id=999")), /не найдено/i);
  await assert.rejects(deleteEmbed("g-embed", actor, new URLSearchParams("sendingId=999")), /Отправка не найдена/);
  const removed = await deleteEmbed("g-embed", actor, new URLSearchParams(`id=${created.id}`));
  assert.deepEqual(removed, { ok: true });
  assert.equal(getEmbeds("g-embed").embeds.length, 0);

  await withToken("", () => assert.rejects(verifyEmbedSendings("g-embed"), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 503));
});

test("roles service: список, валидация сохранения и удаления панели", async () => {
  const { seedGuilds } = await import("./helpers.ts");
  const { deleteRolePanel, listRolePanels, saveRolePanel } = await import("../src/lib/roles.ts");
  await seedGuilds(["g-roles"]);
  const actor = { id: "u-roles", name: "Тестер" };
  assert.deepEqual(listRolePanels("g-roles"), []);
  await assert.rejects(saveRolePanel("g-roles", actor, { embedId: 1, options: [] }), /Добавьте хотя бы одну роль/);
  await assert.rejects(saveRolePanel("g-roles", actor, { embedId: "bad" as never, options: [{ roleId: "123456789012345" }] }), /Выберите отправленное сообщение/);
  await assert.rejects(saveRolePanel("g-roles", actor, { embedId: 999, options: [{ roleId: "123456789012345" }] }), /Шаблон не найден/);
  await assert.rejects(deleteRolePanel("g-roles", actor, 0), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 400);
  await assert.rejects(deleteRolePanel("g-roles", actor, 999), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 404);
});

test("audit service: список, фильтр по разделу и пагинация", async () => {
  const { seedGuilds } = await import("./helpers.ts");
  await seedGuilds(["g-audit"]);
  const { listGuildAudit, recordDashboardChange } = await import("../src/lib/dashboard-audit.ts");
  recordDashboardChange("g-audit", { name: "Модератор" }, "Уровни", "Изменены настройки уровней");
  recordDashboardChange("g-audit", { name: "Модератор" }, "Приветствие", "Изменены настройки приветствия");
  const all = listGuildAudit("g-audit", new URLSearchParams("limit=1&offset=0"));
  assert.equal(all.total, 2);
  assert.equal(all.entries.length, 1);
  const filtered = listGuildAudit("g-audit", new URLSearchParams("section=Уровни"));
  assert.equal(filtered.total, 1);
  assert.equal(filtered.entries[0]?.section, "Уровни");
  assert.equal(listGuildAudit("g-audit", new URLSearchParams("section=Другое")).total, 0);
});

test("stats service: период по умолчанию и пустые данные", async () => {
  const { seedGuilds } = await import("./helpers.ts");
  await seedGuilds(["g-stats"]);
  const { getGuildStats } = await import("../src/lib/guild-stats.ts");
  const fallback = await getGuildStats("g-stats", "invalid");
  assert.equal(fallback.points.length, 7);
  assert.deepEqual(fallback.totals, { joins: 0, leaves: 0, messages: 0, moderation: 0 });
  assert.deepEqual(fallback.topUsers, []);
  assert.deepEqual(fallback.topChannels, []);
  const daily = await getGuildStats("g-stats", "24h");
  assert.equal(daily.points.length, 24);
});

test("admin service: валидация удаления гильдии", async () => {
  const { removeGuildFromBot } = await import("../src/lib/admin.ts");
  await assert.rejects(removeGuildFromBot("bad", { confirm: true }), /Некорректный идентификатор сервера/);
  await assert.rejects(removeGuildFromBot("123456789012345", {}), /Подтвердите действие/);
});

test("sqlite constraint helpers распознают структурированный errcode", async () => {
  const { isForeignKeyError, isUniqueConstraintError } = await import("../src/db/statements.ts");
  assert.equal(isUniqueConstraintError(Object.assign(new Error("constraint failed"), { errcode: 2067 })), true);
  assert.equal(isForeignKeyError(Object.assign(new Error("constraint failed"), { errcode: 787 })), true);
  assert.equal(isUniqueConstraintError(new Error("UNIQUE constraint failed: t.a")), false);
  assert.equal(isForeignKeyError(new Error("boom")), false);
});
