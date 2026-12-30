import { test } from "node:test";
import assert from "node:assert/strict";
import type { Client } from "discord.js";
import { seedGuilds, useTempDb, withToken } from "./helpers.ts";

useTempDb("goplay-test-");
const { claimAppeal, createAppeal, declineAppeal, reviewAppeal, listAppeals, applyAppealReversal, notifyAppealStatus, reversalFor } = await import("../src/lib/appeals.ts");
const { punishmentLabel } = await import("../src/lib/labels.ts");
const { db } = await import("../src/db/database.ts");
const { recordDashboardChange } = await import("../src/lib/dashboard-audit.ts");
const { stmt } = await import("../src/db/statements.ts");
const { recordPunishmentAndOffer } = await import("../src/bot/moderation/index.ts");

await seedGuilds(["g1", "g2"]);
const punishment = (id: number, guildId: string, userId: string, type: string) => db.prepare("INSERT INTO moderation_actions(id,guild_id,user_id,type,reason,created_at) VALUES(?,?,?,?,?,?)").run(id, guildId, userId, type, `${type} reason`, 1_000_000);
punishment(1, "g1", "u1", "ban");
punishment(2, "g1", "u1", "timeout");
punishment(3, "g1", "u2", "warn");
punishment(4, "g2", "u1", "ban");
punishment(5, "g1", "u1", "automod");
punishment(6, "g1", "u1", "untimeout");
punishment(7, "g1", "u1", "ban");
punishment(8, "g1", "u2", "warn");
punishment(9, "g1", "u1", "warn");
punishment(10, "g1", "u1", "ban");
punishment(13, "g1", "u1", "ban");
punishment(14, "g1", "u1", "automod");
punishment(15, "g1", "u1", "ban");

test("create appeal: happy path copies the punishment type and starts pending", () => {
  const result = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 1, reason: "Я не отправлял это сообщение." });
  assert.ok(result.ok);
  assert.equal(result.value.status, "pending");
  assert.equal(result.value.type, "ban");
  assert.equal(result.value.reason, "Я не отправлял это сообщение.");
  assert.equal(result.value.moderator_comment, null);
  assert.equal(result.value.reviewed_by, null);
});

test("create appeal rejects unknown, foreign and short-reason requests", () => {
  assert.equal(createAppeal({ guildId: "g1", userId: "u1", punishmentId: 999, reason: "Достаточно длинная причина" }).ok, false);
  assert.equal(createAppeal({ guildId: "g1", userId: "u1", punishmentId: 4, reason: "Достаточно длинная причина" }).ok, false, "наказание с другого сервера");
  assert.equal(createAppeal({ guildId: "g1", userId: "u1", punishmentId: 3, reason: "Достаточно длинная причина" }).ok, false, "чужое наказание");
  assert.equal(createAppeal({ guildId: "g1", userId: "u1", punishmentId: 2, reason: "коротк" }).ok, false, "слишком короткая причина");
  assert.equal(createAppeal({ guildId: "g1", userId: "u2", punishmentId: 1, reason: "Достаточно длинная причина" }).ok, false, "чужой наказанный");
});

test("one open appeal per punishment: service check and unique index", () => {
  const first = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 2, reason: "Тайм-аут был несправедливым." });
  assert.ok(first.ok);
  const second = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 2, reason: "Вторая попытка апелляции." });
  assert.equal(second.ok, false);
  assert.match((second as { error: string }).error, /#\d+/);
  assert.throws(() => db.prepare("INSERT INTO appeals(guild_id,user_id,punishment_id,type,reason,status,created_at,updated_at) VALUES('g1','u1',2,'timeout','прямая вставка','pending',1,1)").run(), /UNIQUE/i);
});

test("a finished appeal permanently blocks a new one", () => {
  const appeal = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 15, reason: "Апелляция для проверки терминального статуса." });
  assert.ok(appeal.ok);
  const reviewed = reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "rejected", reviewerId: "mod1", comment: "нет оснований" });
  assert.ok(reviewed.ok);
  assert.equal(reviewed.value.appeal.status, "rejected");
  const retry = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 15, reason: "Апелляция после отклонения." });
  assert.equal(retry.ok, false, "после решения новая апелляция не создаётся");
});

test("claimAppeal столбит апелляцию до Discord-действия и не даёт застолбить закрытую", () => {
  punishment(20, "g1", "u1", "ban");
  const appeal = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 20, reason: "Проверка атомарного захвата апелляции." });
  assert.ok(appeal.ok);
  const claimed = claimAppeal("g1", appeal.value.id, "mod1", "в работе");
  assert.equal(claimed?.status, "reviewing");
  assert.ok(reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "rejected", reviewerId: "mod1" }).ok);
  assert.equal(claimAppeal("g1", appeal.value.id, "mod2", null), null);
});

test("status transitions follow the state machine", () => {
  const appeal = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 5, reason: "Автомодерация сработала ошибочно." });
  assert.ok(appeal.ok);
  const reviewing = reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "reviewing", reviewerId: "mod1" });
  assert.ok(reviewing.ok);
  assert.equal(reviewing.value.appeal.status, "reviewing");
  assert.equal(reviewing.value.appeal.reviewed_by, "mod1");
  assert.equal(reviewing.value.reversal, null, "нет отмены наказания при взятии в работу");
  assert.equal(reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "reviewing", reviewerId: "mod1" }).ok, false, "повторное взятие запрещено");
  const approved = reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "approved", reviewerId: "mod1", comment: "Ок, разблокирую." });
  assert.ok(approved.ok);
  assert.equal(approved.value.appeal.status, "approved");
  assert.equal(approved.value.appeal.moderator_comment, "Ок, разблокирую.");
  assert.equal(reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "rejected", reviewerId: "mod1" }).ok, false, "терминальное состояние не меняется");
});

test("approval reversal matches the punishment type", () => {
  const ban = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 7, reason: "Прошу снять бан, я исправлюсь." });
  assert.ok(ban.ok);
  const banApproved = reviewAppeal({ guildId: "g1", appealId: ban.value.id, action: "approved", reviewerId: "mod1" });
  assert.ok(banApproved.ok);
  assert.equal(banApproved.value.reversal, "unban");
  assert.equal(reversalFor("ban"), "unban");
  assert.equal(reversalFor("timeout"), "untimeout");
  assert.equal(reversalFor("warn"), null);
  assert.equal(reversalFor("kick"), null);
  assert.equal(reversalFor("automod"), null);
  assert.equal(reversalFor("untimeout"), null);
});

test("automod appeal stores the concrete punishment type so approval reverses it", () => {
  const appeal = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 14, reason: "Автомодерация забанила по ошибке.", type: "ban" });
  assert.ok(appeal.ok);
  assert.equal(appeal.value.type, "ban", "тип из оффера, а не generic 'automod'");
  const approved = reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "approved", reviewerId: "mod1" });
  assert.ok(approved.ok);
  assert.equal(approved.value.reversal, "unban");
});

test("review rejects unknown appeals and appeals of other guilds", () => {
  assert.equal(reviewAppeal({ guildId: "g1", appealId: 9999, action: "approved", reviewerId: "mod1" }).ok, false);
  const appeal = createAppeal({ guildId: "g2", userId: "u1", punishmentId: 4, reason: "Кик был ошибкой модератора." });
  assert.ok(appeal.ok);
  const crossGuild = reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "approved", reviewerId: "mod1" });
  assert.equal(crossGuild.ok, false);
  assert.equal((crossGuild as { status: number }).status, 404);
});

test("listAppeals supports status, user, moderator and date filters", () => {
  assert.ok(listAppeals({ guildId: "g1" }).length >= 4, "все апелляции сервера");
  assert.ok(listAppeals({ guildId: "g1", status: "pending" }).every(a => a.status === "pending"));
  assert.ok(listAppeals({ guildId: "g1", userId: "u2" }).every(a => a.user_id === "u2"));
  const byModerator = listAppeals({ guildId: "g1", moderatorId: "mod1" });
  assert.ok(byModerator.length > 0 && byModerator.every(a => a.reviewed_by === "mod1"));
  assert.ok(listAppeals({ guildId: "g1", from: 2_000_000 }).every(a => a.created_at >= 2_000_000));
  assert.equal(listAppeals({ guildId: "g1", to: 1_500_000 }).length, 0, "все апелляции новее этого порога");
  assert.equal(listAppeals({ guildId: "g2", status: "approved" }).length, 0, "g1 не влияет на g2");
  const viewed = listAppeals({ guildId: "g1" })[0];
  assert.ok(viewed && "punishment_reason" in viewed && "punishment_created_at" in viewed, "список содержит данные наказания");
});

test("punishment reversal talks to Discord REST and swallows failures", async t => {
  const calls: { url: string; init: RequestInit }[] = [];
  let failing = false;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (failing) throw new Error("network down");
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(null, { status: 204 });
  });
  await withToken("test-token", async () => {
    const unban = await applyAppealReversal("ru", "g1", "u1", "unban");
    assert.equal(unban.ok, true);
    assert.match(calls[0]!.url, /\/guilds\/g1\/bans\/u1$/);
    assert.equal(calls[0]!.init.method, "DELETE");
    const unbanHeaders = new Headers(calls[0]!.init.headers);
    assert.ok(!unbanHeaders.has("content-type"), "DELETE без тела не должен нести content-type");
    const untimeout = await applyAppealReversal("ru", "g1", "u1", "untimeout");
    assert.equal(untimeout.ok, true);
    assert.match(calls[1]!.url, /\/guilds\/g1\/members\/u1$/);
    assert.equal(calls[1]!.init.method, "PATCH");
    assert.ok(new Headers(calls[1]!.init.headers).has("content-type"), "PATCH с телом несёт content-type");
    failing = true;
    assert.equal((await applyAppealReversal("ru", "g1", "u1", "unban")).ok, false);
  });
});

test("status DM: content is sent, failures never change the stored status", async t => {
  const created = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 6, reason: "Несколько длинная причина апелляции." });
  assert.ok(created.ok);
  const taken = reviewAppeal({ guildId: "g1", appealId: created.value.id, action: "reviewing", reviewerId: "mod1" });
  assert.ok(taken.ok);
  const bodies: { url: string; body: string }[] = [];
  let failing = false;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (failing) throw new Error("dm blocked");
    bodies.push({ url: String(url), body: String(init?.body ?? "") });
    return new Response(String(url).includes("/messages") ? "{}" : '{"id":"ch1"}', { status: 200 });
  });
  await withToken("test-token", async () => {
    assert.equal(await notifyAppealStatus(taken.value.appeal), true);
    assert.match(bodies[0]!.url, /\/users\/@me\/channels$/);
    assert.match(bodies[0]!.body, /recipient_id/);
    assert.match(bodies[0]!.body, /"recipient_id":"u1"/);
    assert.match(bodies[1]!.body, /Апелляция #\d+.*взята в работу/);
    const rejected = reviewAppeal({ guildId: "g1", appealId: created.value.id, action: "rejected", reviewerId: "mod1", comment: "Причина не подтвердилась." });
    assert.ok(rejected.ok);
    assert.equal(await notifyAppealStatus(rejected.value.appeal), true);
    assert.match(bodies.at(-1)!.body, /Комментарий модератора: Причина не подтвердилась\./);
    failing = true;
    const pending = createAppeal({ guildId: "g1", userId: "u2", punishmentId: 8, reason: "Достаточно длинная причина." });
    assert.ok(pending.ok);
    assert.equal(await notifyAppealStatus(pending.value), false);
    const row = db.prepare("SELECT status FROM appeals WHERE id=?").get(pending.value.id) as { status: string };
    assert.equal(row.status, "pending", "ошибка DM не меняет состояние");
  });
});

test("declineAppeal closes the punishment for appeals forever", () => {
  const pending = declineAppeal({ guildId: "g1", userId: "u1", punishmentId: 2 });
  assert.equal(pending.ok, false, "нельзя отказаться, если апелляция уже подана");
  const declined = declineAppeal({ guildId: "g1", userId: "u1", punishmentId: 10 });
  assert.ok(declined.ok);
  assert.ok(declined.value);
  assert.equal(declined.value.status, "declined");
  assert.equal(declined.value.reason, "Пользователь отказался от апелляции");
  const again = declineAppeal({ guildId: "g1", userId: "u1", punishmentId: 10 });
  assert.ok(again.ok);
  assert.equal(again.value, null, "повторный клик не создаёт дубль");
  const appeal = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 10, reason: "Я передумал, хочу апелляцию." });
  assert.equal(appeal.ok, false);
  assert.match((appeal as { error: string }).error, /отказались/);
  assert.equal(declineAppeal({ guildId: "g1", userId: "u2", punishmentId: 10 }).ok, false, "чужой не может отказаться");
  assert.equal(declineAppeal({ guildId: "g1", userId: "u1", punishmentId: 999 }).ok, false, "несуществующее наказание");
});

test("declined appeals are listed and cannot be reviewed", () => {
  const rows = listAppeals({ guildId: "g1", status: "declined" });
  assert.ok(rows.length >= 1);
  assert.ok(rows.every(a => a.status === "declined"));
  assert.ok(rows[0] && "punishment_reason" in rows[0], "список содержит данные наказания");
  const reviewed = reviewAppeal({ guildId: "g1", appealId: rows[0]!.id, action: "approved", reviewerId: "mod1" });
  assert.equal(reviewed.ok, false, "declined нельзя обработать");
});

test("review is recorded in the dashboard audit log", () => {
  const appeal = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 9, reason: "Достаточно длинная причина." });
  assert.ok(appeal.ok);
  const reviewed = reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "closed", reviewerId: "mod1" });
  assert.ok(reviewed.ok);
  recordDashboardChange("g1", { name: "Модератор" }, "Апелляции", `Апелляция #${appeal.value.id}: статус «Закрыта»`);
  const entry = db.prepare("SELECT section,summary FROM dashboard_audit WHERE guild_id='g1' ORDER BY created_at DESC LIMIT 1").get() as { section: string; summary: string };
  assert.equal(entry.section, "Апелляции");
  assert.match(entry.summary, /Апелляция #\d+/);
});

test("an approved warn appeal removes the warn from the warnings list", () => {
  punishment(11, "g1", "u2", "warn");
  punishment(12, "g1", "u2", "warn");
  const before = (stmt.warns.all("g1", "u2") as { reason: string }[]).length;
  const appeal = createAppeal({ guildId: "g1", userId: "u2", punishmentId: 11, reason: "Достаточно длинная причина." });
  assert.ok(appeal.ok);
  assert.equal((stmt.warns.all("g1", "u2") as { reason: string }[]).length, before, "pending-апелляция не влияет на список");
  assert.ok(reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "approved", reviewerId: "mod1" }).ok);
  assert.equal((stmt.warns.all("g1", "u2") as { reason: string }[]).length, before - 1, "одобренная апелляция убирает warn из списка");
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM moderation_actions WHERE id=11 AND type='warn'").get() as { count: number }).count, 1, "запись наказания остаётся в БД для истории");
});

test("recordPunishmentAndOffer writes the row and offers only for punishable types", () => {
  const sent: { userId: string; content: string }[] = [];
  const fakeClient = { users: { send: async (userId: string, payload: { content: string }) => { sent.push({ userId, content: payload.content }); return null; } } } as unknown as Client;
  recordPunishmentAndOffer(fakeClient, { guildId: "g1", guildName: "g1", userId: "u2", type: "timeout", reason: "ручной тайм-аут" });
  const row = db.prepare("SELECT * FROM moderation_actions WHERE guild_id='g1' AND user_id='u2' AND type='timeout' AND reason='ручной тайм-аут'").get();
  assert.ok(row, "строка наказания записана");
  assert.equal(sent.length, 1, "оффер отправлен");
  assert.match(sent[0]!.content, /Тайм-аут/);
  recordPunishmentAndOffer(fakeClient, { guildId: "g1", guildName: "g1", userId: "u2", type: "kick", reason: "ручной кик" });
  assert.equal(sent.length, 1, "кик не предлагает апелляцию");
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM moderation_actions WHERE guild_id='g1' AND user_id='u2' AND type='kick' AND reason='ручной кик'").get() as { count: number }).count, 1, "кик всё равно записывается");
  recordPunishmentAndOffer(fakeClient, { guildId: "g1", guildName: "g1", userId: "u2", type: "untimeout", reason: "снят" });
  assert.equal(sent.length, 1, "untimeout не предлагает апелляцию");
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM moderation_actions WHERE guild_id='g1' AND user_id='u2' AND type='untimeout'").get() as { count: number }).count, 1, "untimeout всё равно записывается");
});

test("decision DM carries the outcome, punishment info and moderator comment", async t => {
  const appeal = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 13, reason: "Прошу пересмотреть бан." });
  assert.ok(appeal.ok);
  const approved = reviewAppeal({ guildId: "g1", appealId: appeal.value.id, action: "approved", reviewerId: "mod1", comment: "Ошибка модератора, снимаю." });
  assert.ok(approved.ok);
  const bodies: { url: string; body: string }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    bodies.push({ url: String(url), body: String(init?.body ?? "") });
    return new Response(String(url).includes("/messages") ? "{}" : '{"id":"ch1"}', { status: 200 });
  });
  await withToken("test-token", async () => {
    assert.equal(await notifyAppealStatus(approved.value.appeal, { ok: true, label: "Бан" }), true);
    const sent = bodies.at(-1)!.body;
    assert.match(sent, /одобрена/);
    assert.match(sent, /Наказание: \*\*Бан\*\*/);
    assert.match(sent, /Снят: Бан\./);
    assert.match(sent, /Ваша причина: Прошу пересмотреть бан\./);
    assert.match(sent, /Комментарий модератора: Ошибка модератора, снимаю\./);
  });
});

test("punishment labels cover every moderation action type", () => {
  for (const type of ["warn", "timeout", "kick", "ban", "untimeout", "automod"]) assert.ok(punishmentLabel("ru", type), type);
});
test("reviewGuildAppeal: сервисный слой, ApiError, аудит и статус", async () => {
  const { reviewGuildAppeal } = await import("../src/lib/appeals.ts");
  const actor = { id: "actor", name: "Модератор" };
  await assert.rejects(reviewGuildAppeal("g1", actor, "mod1", 9999, { action: "rejected" }), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 404);
  await assert.rejects(reviewGuildAppeal("g1", actor, "mod1", 1, { action: "bad" }), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 400);
  punishment(31, "g1", "u1", "warn");
  const created = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 31, reason: "Достаточно длинная причина для теста." });
  assert.ok(created.ok);
  const result = await reviewGuildAppeal("g1", actor, "mod1", created.value.id, { action: "rejected", comment: "Нет оснований." });
  assert.equal(result.ok, true);
  assert.equal(result.appeal.status, "rejected");
  assert.equal(result.reversal, null);
  await assert.rejects(reviewGuildAppeal("g1", actor, "mod1", created.value.id, { action: "rejected" }), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 409);
  const audit = db.prepare("SELECT summary FROM dashboard_audit WHERE guild_id='g1' ORDER BY id DESC LIMIT 1").get() as { summary: string };
  assert.match(audit.summary, /Апелляция #\d+/);
  assert.match(audit.summary, /комментарий: Нет оснований/);
});

test("reviewGuildAppeal откатывает claim при ошибке снятия наказания в Discord", async t => {
  const { reviewGuildAppeal } = await import("../src/lib/appeals.ts");
  punishment(41, "g1", "u1", "ban");
  const appeal = createAppeal({ guildId: "g1", userId: "u1", punishmentId: 41, reason: "Достаточно длинная причина для теста." });
  assert.ok(appeal.ok);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("network down"); });
  await withToken("test-token", async () => {
    await assert.rejects(
      reviewGuildAppeal("g1", { id: "actor", name: "Модератор" }, "mod1", appeal.value.id, { action: "approved", comment: "Снимаю бан." }),
      (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 502,
    );
  });
  const pending = stmt.appealById.get(appeal.value.id, "g1")!;
  assert.equal(pending.status, "pending");
  assert.equal(pending.reviewed_by, null);
  assert.equal(pending.moderator_comment, null);
  const retried = await reviewGuildAppeal("g1", { id: "actor", name: "Модератор" }, "mod2", appeal.value.id, { action: "rejected" });
  assert.equal(retried.ok, true);
  assert.equal(retried.appeal.status, "rejected");
});

test("listGuildAppeals: валидный запрос и ApiError на некорректный статус", async () => {
  const { listGuildAppeals } = await import("../src/lib/appeals.ts");
  const result = await listGuildAppeals("g1", new URL("https://app.test/api?status=rejected"));
  assert.ok(result.appeals.length >= 1);
  assert.ok(result.appeals.every(appeal => appeal.status === "rejected"));
  await assert.rejects(listGuildAppeals("g1", new URL("https://app.test/api?status=unknown")), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 400);
});
