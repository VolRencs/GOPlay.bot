import { test } from "node:test";
import assert from "node:assert/strict";
import { seedGuilds, useTempDb, withToken } from "./helpers.ts";

useTempDb("goplay-events-test-");
import { emptyEventForm, eventDraftFromItem, eventFormFromDraft, eventPayloadFromDraft, nonEmptyFields, parseReminderInput, type EventInputDto } from "../src/contracts/events.ts";
const { db } = await import("../src/db/database.ts");
const store = await import("../src/lib/events/store.ts");
const embed = await import("../src/lib/events/store.ts");
const { applyEventRole, insertEvent, updateEvent, getEvent, getEventInGuild, listEventsPage, deleteEvent, eventCounts, joinEvent, leaveEvent, nextScheduledEvent, removeParticipant, removeParticipantFromGuild, claimReminder, dueReminders, sendReminderDm, transitionDueEvents, clampEventInput, updateEventMessage, detachEventMessage } = store;
const listEvents = (guildId: string) => listEventsPage(guildId, 1000, 0).events;
const { parseEventEmbed, parseEventButtons, renderEventEmbed, renderEventButtons, renderableOf } = embed;

await seedGuilds(["g1", "g2", "g3"]);

const now = Date.now();
const baseInput = (): EventInputDto => ({
  channelId: "111111111111111111", messageId: null,
  embed: { title: "Киновечер", description: "Смотрим кино в голосовом", color: 123, footer: { text: "Событие" }, timestamp: true },
  buttons: [{ key: "join", label: "Участвовать", emoji: "✅", style: "primary", enabled: true, order: 1 }, { key: "leave", label: "Отказаться", emoji: "❌", style: "danger", enabled: true, order: 2 }],
  scheduledAt: now + 86_400_000, maxParticipants: 2, registrationEnabled: true, waitlistEnabled: true,
  status: "scheduled", eventRoleId: "222222222222222222", reminders: [60, 1440], recurrence: { freq: "none", interval: 1 },
});

test("insertEvent stores the row and creates a series root for recurring events", () => {
  const row = insertEvent("g1", baseInput());
  assert.equal(row.guild_id, "g1");
  assert.equal(row.message_id, null);
  assert.equal(parseEventEmbed(row.embed_json).title, "Киновечер");
  assert.equal(parseEventButtons(row.buttons_json).length, 2);
  const sanitized = parseEventButtons(JSON.stringify([{ key: "join", order: "bad", style: "unknown", enabled: false, label: 42 }]));
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0]?.style, "primary");
  assert.equal(sanitized[0]?.order, 1);
  assert.equal(sanitized[0]?.enabled, false);
  assert.equal(sanitized[0]?.label, "Участвовать");
  assert.equal(row.series_id, null, "без повторения серия не нужна");
  const recurring = insertEvent("g1", { ...baseInput(), recurrence: { freq: "weekly", interval: 1 } });
  assert.equal(recurring.series_id, recurring.id, "повторяющееся событие — корень своей серии");
});

test("insertEvent with explicit id is respected (message custom ids need it)", () => {
  const row = insertEvent("g1", { ...baseInput(), id: "custom-id-1" });
  assert.equal(row.id, "custom-id-1");
});

test("clampEventInput validates and normalizes", () => {
  assert.ok("error" in clampEventInput({ ...baseInput(), channelId: "abc" }), "плохой канал");
  assert.ok("error" in clampEventInput({ ...baseInput(), scheduledAt: 0 }), "нет даты");
  assert.ok("error" in clampEventInput({ ...baseInput(), scheduledAt: 1e20 }), "дата за пределами Date");
  assert.ok("error" in clampEventInput({ ...baseInput(), scheduledAt: "1700000000000" }), "строка вместо даты отклоняется");
  assert.ok("error" in clampEventInput({ ...baseInput(), registrationEnabled: "false" }), "строка вместо boolean отклоняется");
  assert.ok("error" in clampEventInput({ ...baseInput(), maxParticipants: 1.5 }), "дробный лимит отклоняется");
  assert.ok("error" in clampEventInput({ ...baseInput(), maxParticipants: Number.NaN }), "NaN-лимит отклоняется");
  assert.ok("error" in clampEventInput({ ...baseInput(), payload: { title: "   " } }), "пустой embed");
  const ok = clampEventInput({ ...baseInput(), maxParticipants: 9999999, reminders: [0, 60, 60, 999999999, -5, 1440], payload: { title: "Киновечер", timestamp: true }, recurrence: { freq: "custom", interval: 42 } });
  assert.ok(!("error" in ok));
  assert.equal(ok.maxParticipants, 100000, "лимит обрезается до 100 000");
  assert.deepEqual(ok.reminders, [60, 1440], "дубли убираются, мусор отсекается, порядок сохраняется");
  assert.equal(ok.recurrence.freq, "custom");
  assert.equal(ok.buttons.length, 2, "кнопки по умолчанию на месте");
});

test("join/leave happy path and duplicates", () => {
  const row = insertEvent("g1", baseInput());
  const first = joinEvent(row.id, "u1", "g1");
  assert.deepEqual(first, { ok: true, action: "joined", state: "joined", counts: { joined: 1, waitlist: 0 } });
  const again = joinEvent(row.id, "u1", "g1");
  assert.equal(again.ok && again.action, "already_joined");
  assert.equal(eventCounts(row.id).joined, 1);
  const leave = leaveEvent(row.id, "u1", "g1");
  assert.equal(leave.ok && leave.action, "left");
  assert.equal(eventCounts(row.id).joined, 0);
  const notRegistered = leaveEvent(row.id, "u1", "g1");
  assert.equal(notRegistered.ok && notRegistered.action, "not_registered");
});

test("join respects guild scope, closed status and disabled registration", () => {
  const row = insertEvent("g2", baseInput());
  assert.equal(joinEvent(row.id, "u1", "g1").ok, false, "чужой сервер");
  const closed = updateEvent("g2", row.id, { ...baseInput(), status: "completed" })!;
  assert.equal(joinEvent(closed.id, "u1", "g2").ok, false, "завершено — закрыто");
  const noReg = updateEvent("g2", row.id, { ...baseInput(), status: "scheduled", registrationEnabled: false })!;
  assert.equal(joinEvent(noReg.id, "u1", "g2").ok, false, "регистрация выключена");
  const live = updateEvent("g2", row.id, { ...baseInput(), status: "live" })!;
  assert.equal(joinEvent(live.id, "u1", "g2").ok, false, "идёт — регистрация закрыта");
});

test("waitlist: full event queues users, leaving promotes the first queued", () => {
  const row = insertEvent("g1", { ...baseInput(), maxParticipants: 1, waitlistEnabled: true });
  const first = joinEvent(row.id, "u1", "g1");
  assert.equal(first.ok && first.state, "joined");
  const second = joinEvent(row.id, "u1", "g1");
  assert.equal(second.ok ? second.action : "", "already_joined");
  const queued = joinEvent(row.id, "u2", "g1");
  assert.equal(queued.ok && queued.action, "waitlisted");
  assert.deepEqual(eventCounts(row.id), { joined: 1, waitlist: 1 });
  const third = joinEvent(row.id, "u3", "g1");
  assert.equal(third.ok && third.action, "waitlisted");
  assert.deepEqual(eventCounts(row.id), { joined: 1, waitlist: 2 });
  const left = leaveEvent(row.id, "u1", "g1");
  assert.equal(left.ok && left.action, "promoted");
  assert.equal(left.ok && left.promotedUserId, "u2", "первый в очереди продвигается");
  assert.deepEqual(eventCounts(row.id), { joined: 1, waitlist: 1 });
});

test("waitlist disabled: full event rejects", () => {
  const row = insertEvent("g1", { ...baseInput(), maxParticipants: 1, waitlistEnabled: false });
  joinEvent(row.id, "u1", "g1");
  const rejected = joinEvent(row.id, "u2", "g1");
  assert.equal(rejected.ok, false);
  assert.match((rejected as { error: string }).error, /мест/i);
});

test("removeParticipant and removeParticipantFromGuild promote correctly", () => {
  const row = insertEvent("g1", { ...baseInput(), maxParticipants: 1, waitlistEnabled: true });
  joinEvent(row.id, "u1", "g1");
  joinEvent(row.id, "u2", "g1");
  const removed = removeParticipant(row.id, "u1", "g1");
  assert.ok(removed);
  assert.equal(removed.promotedUserId, "u2");
  assert.deepEqual(eventCounts(row.id), { joined: 1, waitlist: 0 });
  const another = insertEvent("g1", baseInput());
  joinEvent(another.id, "u1", "g1");
  const results = removeParticipantFromGuild("g1", "u1");
  assert.ok(results.some(r => r.eventId === another.id), "участник убран из всех событий сервера");
  assert.equal(eventCounts(another.id).joined, 0);
});

test("reminders: only future ones are scheduled and claims are idempotent", () => {
  const row = insertEvent("g1", { ...baseInput(), scheduledAt: now + 7_200_000, reminders: [60, 9999, 1440] });
  const due = dueReminders(now + 60 * 60_000 + 1000);
  const pending = due.filter(r => r.event_id === row.id);
  assert.equal(pending.length, 1, "прошлые напоминания не планируются");
  const pendingReminder = pending[0];
  assert.ok(pendingReminder);
  assert.ok(claimReminder(pendingReminder.id, now), "первый claim проходит");
  assert.equal(claimReminder(pendingReminder.id, now), false, "повторный claim невозможен");
  assert.equal(dueReminders(now + 10_000).filter(r => r.event_id === row.id).length, 0);
});

test("manual live transition of a recurring event schedules the next occurrence", async () => {
  const row = insertEvent("g3", { ...baseInput(), recurrence: { freq: "daily", interval: 1 } });
  const live = updateEvent("g3", row.id, { ...baseInput(), recurrence: { freq: "daily", interval: 1 }, status: "live" })!;
  assert.equal(live.status, "live");
  const followers = db.prepare("SELECT id FROM events WHERE series_id=? AND status='scheduled'").all(row.id) as { id: string }[];
  assert.equal(followers.length, 1, "следующее повторение запланировано");
});

test("updateEvent обновляет и удаляет следующий экземпляр повторяющейся серии", () => {
  const recurrence = { freq: "daily" as const, interval: 1 };
  const row = insertEvent("g3", { ...baseInput(), recurrence });
  const live = updateEvent("g3", row.id, { ...baseInput(), recurrence, status: "live" })!;
  const followerBefore = nextScheduledEvent("g3", row.id);
  assert.ok(followerBefore);
  const changed = { ...baseInput(), recurrence, status: "live" as const, scheduledAt: live.scheduled_at, embed: { ...baseInput().embed, title: "Новый заголовок" } };
  updateEvent("g3", row.id, changed);
  const followerAfter = nextScheduledEvent("g3", row.id);
  assert.ok(followerAfter);
  assert.equal(followerAfter.id, followerBefore.id, "экземпляр серии переиспользуется");
  assert.equal(parseEventEmbed(followerAfter.embed_json).title, "Новый заголовок");
  updateEvent("g3", row.id, { ...changed, recurrence: { freq: "none", interval: 1 } });
  assert.equal(nextScheduledEvent("g3", row.id), undefined, "отключение повтора убирает запланированный экземпляр");
});

test("updateEvent completes the event: stats snapshot and reminder cleanup", () => {
  const row = insertEvent("g1", baseInput());
  joinEvent(row.id, "u1", "g1");
  joinEvent(row.id, "u2", "g1");
  const completed = updateEvent("g1", row.id, { ...baseInput(), status: "completed" })!;
  assert.equal(completed.status, "completed");
  assert.ok(completed.completed_at, "время завершения записано");
  assert.ok(completed.stats_json);
  const stats = JSON.parse(completed.stats_json!) as Record<string, unknown>;
  assert.equal(stats.participants, 2);
  assert.equal(stats.registered, 2);
  assert.equal(stats.maxParticipants, 2);
  assert.ok(stats.completedAt);
  const undone = updateEvent("g1", row.id, { ...baseInput(), status: "scheduled" })!;
  assert.equal(undone.completed_at, null);
  assert.equal(undone.started_at, null, "возврат в расписание сбрасывает время старта");
  assert.equal(undone.stats_json, null, "повторный переход сбрасывает итоги");
  const cancelled = updateEvent("g1", row.id, { ...baseInput(), status: "cancelled" })!;
  assert.equal(cancelled.status, "cancelled");
  assert.ok(cancelled.cancelled_at);
  const uncancelled = updateEvent("g1", row.id, { ...baseInput(), status: "scheduled" })!;
  assert.equal(uncancelled.cancelled_at, null);
});

test("transitionDueEvents flips overdue events and creates exactly one next instance", () => {
  const row = insertEvent("g1", { ...baseInput(), scheduledAt: now - 60_000, recurrence: { freq: "daily", interval: 1 } });
  const { changed, created } = transitionDueEvents(now);
  const flipped = changed.find(e => e.id === row.id);
  assert.ok(flipped, "просроченное событие переведено в live");
  assert.equal(flipped.status, "live");
  assert.ok(flipped.started_at);
  assert.equal(created.length, 1, "создан ровно один следующий экземпляр");
  const createdFollower = created[0];
  assert.ok(createdFollower);
  assert.equal(createdFollower.series_id, row.id, "наследник привязан к серии");
  assert.equal(createdFollower.scheduled_at, row.scheduled_at + 86_400_000, "следующий экземпляр — через интервал");
  const eventsInGuild = listEvents("g1");
  const followers = eventsInGuild.filter(e => e.recurrence.freq === "daily" && e.status === "scheduled" && e.scheduledAt > row.scheduled_at);
  assert.equal(followers.length, 1, "в базе всё ещё один наследник");
  const follower = followers[0];
  assert.ok(follower);
  assert.equal(transitionDueEvents(now).changed.some(e => e.id === row.id), false, "повторный переход невозможен");
  assert.equal(listEvents("g1").filter(e => e.recurrence.freq === "daily" && e.status === "scheduled" && e.scheduledAt > row.scheduled_at).length, 1, "второй экземпляр не дублируется");
});

test("listEvents выводит counts из participants без отдельного SQL-агрегата", () => {
  const row = insertEvent("g2", { ...baseInput(), maxParticipants: 1, waitlistEnabled: true });
  assert.ok(joinEvent(row.id, "u1", "g2").ok);
  assert.ok(joinEvent(row.id, "u2", "g2").ok);
  const view = listEvents("g2").find(event => event.id === row.id);
  assert.ok(view);
  assert.deepEqual(view.counts, { joined: 1, waitlist: 1 });
  assert.equal(view.participants.length, 2);
});

test("rendering mirrors live state", () => {
  const row = insertEvent("g1", baseInput());
  const counts = { joined: 1, waitlist: 1 };
  const payload = renderEventEmbed("ru", renderableOf(row), parseEventEmbed(row.embed_json), counts);
  assert.equal(payload.title, "Киновечер");
  const dateField = (payload.fields ?? []).find(f => f.name === "🕒 Дата");
  assert.ok(dateField, "дата рендерится полем");
  assert.match(dateField!.value, /^<t:\d+:d> \(<t:\d+:R>\)$/, "формат @time: короткая дата + относительное время");
  assert.ok(!("timestamp" in payload), "служебный timestamp не уходит в Discord");
  assert.deepEqual(payload.footer, { text: "Событие" });
  const names = (payload.fields ?? []).map(f => f.name);
  assert.ok(names.includes("👥 Участники"), "участники добавляются");
  assert.ok(names.includes("⏳ Очередь"), "очередь добавляется");
  assert.ok(!names.includes("Статус"), "статус scheduled не пишется");
  const liveRow = { ...row, status: "live" as const };
  const livePayload = renderEventEmbed("ru", renderableOf(liveRow), parseEventEmbed(row.embed_json), counts);
  assert.ok((livePayload.fields ?? []).some(f => f.name === "Статус" && f.value === "Идёт сейчас"));
  const full = { joined: 2, waitlist: 0 };
  const buttons = renderEventButtons({ ...renderableOf(row), waitlistEnabled: false }, parseEventButtons(row.buttons_json), full);
  assert.deepEqual(buttons.map(b => b.key), ["join", "leave"], "порядок по order");
  assert.ok(buttons.find(b => b.key === "join")!.disabled, "лимит достигнут, очередь выключена — join отключена");
  assert.ok(!buttons.find(b => b.key === "leave")!.disabled);
  const closedButtons = renderEventButtons(renderableOf({ ...row, status: "completed" }), parseEventButtons(row.buttons_json), { joined: 2, waitlist: 0 });
  assert.ok(closedButtons.every(b => b.disabled), "завершено — обе кнопки отключены");
  const liveButtons = renderEventButtons(renderableOf({ ...row, status: "live" as const }), parseEventButtons(row.buttons_json), { joined: 0, waitlist: 0 });
  assert.ok(liveButtons.find(b => b.key === "join")!.disabled, "идёт — записаться нельзя");
  assert.ok(!liveButtons.find(b => b.key === "leave")!.disabled, "идёт — можно отказаться");
});

test("deleteEvent, updateEventMessage and detachEventMessage", () => {
  const row = insertEvent("g1", baseInput());
  const removed = deleteEvent("g1", row.id);
  assert.ok(removed);
  assert.equal(removed.messageId, null);
  assert.equal(removed.embed.title, "Киновечер");
  assert.equal(deleteEvent("g1", row.id), null, "повторное удаление невозможно");
  assert.equal(getEventInGuild("g1", row.id), undefined);
  const other = insertEvent("g1", { ...baseInput(), messageId: "m1" });
  updateEventMessage(other.id, "m2");
  assert.equal(getEvent(other.id)!.message_id, "m2");
  detachEventMessage("m2");
  assert.equal(getEvent(other.id)!.message_id, null);
});

test("listEventsPage отдаёт total и соблюдает limit/offset", () => {
  const before = listEvents("g3").length;
  insertEvent("g3", { ...baseInput(), scheduledAt: now + 1 });
  insertEvent("g3", { ...baseInput(), scheduledAt: now + 2 });
  const first = listEventsPage("g3", 1, 0);
  assert.equal(first.total, before + 2);
  assert.equal(first.events.length, 1);
  const second = listEventsPage("g3", 1, 1);
  assert.equal(second.total, before + 2);
  assert.equal(second.events.length, 1);
  assert.notEqual(first.events[0]!.id, second.events[0]!.id);
});

test("applyEventRole and sendReminderDm do not confirm delivery without a token", async () => {
  await withToken("", async () => {
    const row = insertEvent("g1", baseInput());
    await applyEventRole("g1", "u1", row.event_role_id, true);
    assert.equal(await sendReminderDm("u1", row), "retry");
  });
});

test("event form model: item → payload and draft restoration", () => {
  const row = { ...baseInput(), id: "evt-1", stats: null, counts: { joined: 2, waitlist: 0 }, participants: [] };
  const draft = eventDraftFromItem(row);
  assert.equal(draft.title, "Киновечер");
  assert.equal(draft.joinLabel, "Участвовать");
  const payload = eventPayloadFromDraft(draft, { scheduledAt: 1_700_000_000_000 });
  assert.equal(payload.title, undefined);
  assert.deepEqual((payload.payload as { title: string }).title, "Киновечер");
  assert.deepEqual(parseReminderInput(" 60, bad, 1440, -1 "), [60, 1440]);
  assert.deepEqual(nonEmptyFields([{ name: "A", value: "B" }, { name: " ", value: "x" }]), [{ name: "A", value: "B" }]);
  const current = emptyEventForm();
  const restored = eventFormFromDraft({ editingId: "evt-1", title: "Новое", status: "live", joinStyle: "danger", reminders: "60", timestamp: false }, current);
  assert.equal(restored?.editingId, "evt-1");
  assert.equal(restored?.draft.title, "Новое");
  assert.equal(restored?.draft.status, "live");
  assert.equal(restored?.draft.joinStyle, "danger");
  assert.equal(restored?.draft.timestamp, false);
  assert.equal(eventFormFromDraft({ editingId: "x" }, current), null);
});

test("runGuildCleanup: валидация цели, очистка audit, маркер и запись аудита", async () => {
  const { runGuildCleanup } = await import("../src/lib/server-cleanup.ts");
  const actor = { id: "u-cleanup", name: "Модератор" };
  await assert.rejects(runGuildCleanup("g1", actor, "unknown"), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 400);
  db.prepare("INSERT OR IGNORE INTO guilds(id,name) VALUES('g-clean','G')").run();
  const markerBefore = db.prepare("SELECT updated_at FROM cleanup_markers WHERE guild_id='g-clean' AND target='audit'").get();
  assert.equal(markerBefore, undefined);
  const result = await runGuildCleanup("g-clean", actor, "audit");
  assert.deepEqual(result, { ok: true, removed: 0 });
  const marker = db.prepare("SELECT updated_at FROM cleanup_markers WHERE guild_id='g-clean' AND target='audit'").get() as { updated_at: number };
  assert.ok(marker.updated_at > 0);
  const version = db.prepare("SELECT version FROM guild_settings_version WHERE guild_id='g-clean'").get() as { version: number };
  assert.equal(version.version, 1);
  const audit = db.prepare("SELECT summary FROM dashboard_audit WHERE guild_id='g-clean' ORDER BY id DESC LIMIT 1").get() as { summary: string };
  assert.match(audit.summary, /Очищено/);
});

test("events service: ошибки ApiError и удаление участника без Discord", async () => {
  const { deleteGuildEvent, saveGuildEvent } = await import("../src/lib/events/service.ts");
  const actor = { id: "u-events", name: "Тестер" };
  await assert.rejects(saveGuildEvent("g1", actor, null, {}), /Выберите канал/);
  await withToken("", async () => {
    const payload = { channelId: "111111111111111111", scheduledAt: now + 3_600_000, payload: { title: "Тест" } };
    await assert.rejects(saveGuildEvent("g1", actor, null, payload), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 503);
  });
  await assert.rejects(deleteGuildEvent("g1", actor, "missing", "bad"), /Некорректный ID участника/);
  await assert.rejects(deleteGuildEvent("g1", actor, "missing", null), /Событие не найдено/);

  const row = insertEvent("g1", baseInput());
  const participantId = "123456789012345";
  assert.equal(joinEvent(row.id, participantId, "g1").ok, true);
  await withToken("", async () => {
    const result = await deleteGuildEvent("g1", actor, row.id, participantId);
    assert.deepEqual(result, { ok: true, promotedUserId: null });
  });
  assert.equal(eventCounts(row.id).joined, 0);
});
