import { withTransaction } from "../../db/database.ts";
import { recordAchievementMetric } from "../achievements/service.ts";
import { deliverDiscordDM, discordFetch, type DiscordDmResult } from "../discord-api.ts";
import { dmAllowed, stmt } from "../../db/statements.ts";
import type { EventGuildParticipantRow } from "../../db/statements.ts";
import { logger } from "../logger.ts";
import { eventsTr, guildLang, trFor, type Locale } from "../i18n.ts";
import { DAY_MS, buttonStyleId, clampNumber } from "../constants.ts";
import { isSnowflake } from "../ids.ts";
import { parseFlag, safeJson } from "../json.ts";
import {
  DEFAULT_EVENT_BUTTONS, MAX_PARTICIPANTS_LIMIT, MAX_RECURRENCE_INTERVAL_DAYS, MAX_REMINDER_MINUTES,
  eventButtonStyles, eventStatuses, recurrenceFrequencies,
  type EventButton, type EventCounts, type EventEmbed, type EventEmbedPayload, type EventRecurrence, type EventRow,
  type EventStatus, type JoinResult, type LeaveResult, type ParticipantRow, type RenderableEvent, type RenderedEventButton,
} from "../../contracts/events.ts";
import type { EventInputDto, EventViewDto } from "../../contracts/events.ts";
import { fitEmbed, normalizeEmbedContent, toDiscordEmbed } from "../../contracts/embeds.ts";
import { eventStatusMeta } from "../labels.ts";

export function clampEventInput(input: Record<string, unknown>): EventInputDto | { error: string } {
  if (!input || typeof input !== "object") return { error: "Некорректные данные события." };
  const channelId = typeof input.channelId === "string" ? input.channelId : "";
  if (!isSnowflake(channelId)) return { error: "Выберите канал для события." };
  const scheduledAt = input.scheduledAt;
  if (typeof scheduledAt !== "number" || !Number.isSafeInteger(scheduledAt) || scheduledAt <= 0 || scheduledAt > 8_640_000_000_000_000) return { error: "Укажите дату и время события." };
  const status: EventStatus | undefined = input.status === undefined ? "scheduled" : eventStatuses.find(value => value === input.status);
  if (!status) return { error: "Некорректный статус события." };
  if (input.maxParticipants !== undefined && (typeof input.maxParticipants !== "number" || !Number.isInteger(input.maxParticipants))) return { error: "Некорректный лимит участников." };
  if ((input.registrationEnabled !== undefined && typeof input.registrationEnabled !== "boolean") || (input.waitlistEnabled !== undefined && typeof input.waitlistEnabled !== "boolean")) return { error: "Некорректные настройки регистрации." };
  const maxParticipants = clampNumber(input.maxParticipants, 0, 0, MAX_PARTICIPANTS_LIMIT, "integer");
  const eventRoleId = input.eventRoleId === undefined || input.eventRoleId === null || input.eventRoleId === ""
    ? null
    : typeof input.eventRoleId === "string" && isSnowflake(input.eventRoleId) ? input.eventRoleId : undefined;
  if (eventRoleId === undefined) return { error: "Некорректная роль события." };
  const reminders = sanitizeReminders(input.reminders);
  const recurrence: EventRecurrence = parseEventRecurrence(input.recurrence);
  const embed = cleanEmbed(input.payload);
  const buttons = cleanButtons(input.buttons);
  if (!embed.title && !embed.description && !embed.fields?.length) return { error: "Заполните сообщение события: заголовок, описание или хотя бы одно поле." };
  return {
    channelId, messageId: null, embed, buttons, scheduledAt, maxParticipants,
    registrationEnabled: parseFlag(input.registrationEnabled, true),
    waitlistEnabled: parseFlag(input.waitlistEnabled, true),
    status, eventRoleId, reminders, recurrence,
  };
}

function toEventViewBase(row: EventRow): Omit<EventViewDto, "counts" | "participants"> {
  return {
    id: row.id, channelId: row.channel_id,
    embed: parseEventEmbed(row.embed_json), buttons: parseEventButtons(row.buttons_json),
    scheduledAt: row.scheduled_at, maxParticipants: row.max_participants,
    registrationEnabled: Boolean(row.registration_enabled), waitlistEnabled: Boolean(row.waitlist_enabled),
    status: row.status, eventRoleId: row.event_role_id,
    reminders: parseEventReminders(row.reminders_json), recurrence: parseEventRecurrence(row.recurrence_json),
    stats: safeJson<Record<string, unknown> | null>(row.stats_json, null),
  };
}

function assembleEventViews(rows: EventRow[], participantRows: EventGuildParticipantRow[]): EventViewDto[] {
  if (!rows.length) return [];
  const grouped = Map.groupBy(participantRows, participant => participant.eventId);
  return rows.map(row => {
    const participants = (grouped.get(row.id) ?? []).map(p => ({ userId: p.userId, joinedAt: p.joinedAt, waitlist: Boolean(p.waitlist) }));
    const counts: EventCounts = { joined: 0, waitlist: 0 };
    for (const participant of participants) { if (participant.waitlist) counts.waitlist++; else counts.joined++; }
    return { ...toEventViewBase(row), counts, participants };
  });
}

export function listEventsPage(guildId: string, limit: number, offset: number): { events: EventViewDto[]; total: number } {
  const rows = stmt.eventListPage.all(guildId, limit, offset);
  const total = stmt.eventCount.get(guildId)?.total ?? 0;
  const participantRows = rows.length ? stmt.eventParticipantsByEventIds.all(JSON.stringify(rows.map(row => row.id))) : [];
  return { events: assembleEventViews(rows, participantRows), total };
}

function recomputeReminders(event: EventRow): void {
  stmt.reminderDeleteUnsent.run(event.id);
  if (event.status === "completed" || event.status === "cancelled") return;
  const now = Date.now();
  const offsets = parseEventReminders(event.reminders_json);
  for (const offset of offsets) {
    const dueAt = event.scheduled_at - offset * 60_000;
    if (dueAt > now) stmt.reminderInsert.run(event.id, dueAt);
  }
}

function nextOccurrenceAt(event: EventRow, recurrence: EventRecurrence, now: number): number {
  const step = intervalDays(recurrence) * DAY_MS;
  const steps = Math.max(1, Math.floor((now - event.scheduled_at) / step) + 1);
  return event.scheduled_at + steps * step;
}

function ensureNextOccurrence(event: EventRow, now: number): EventRow | null {
  const recurrence = parseEventRecurrence(event.recurrence_json);
  if (recurrence.freq === "none") return null;
  const seriesId = event.series_id ?? event.id;
  if (stmt.eventNextInSeries.get(seriesId, event.id)) return null;
  const id = crypto.randomUUID();
  const at = Date.now();
  stmt.eventInsert.run(id, event.guild_id, event.channel_id, null, seriesId, event.embed_json, event.buttons_json, nextOccurrenceAt(event, recurrence, now), event.max_participants, event.registration_enabled, event.waitlist_enabled, "scheduled", event.event_role_id, event.reminders_json, event.recurrence_json, at, at, null, null, null, null);
  const follower = stmt.eventGet.get(id)!;
  recomputeReminders(follower);
  return follower;
}

function syncNextOccurrence(event: EventRow, now: number): void {
  const recurrence = parseEventRecurrence(event.recurrence_json);
  const seriesId = event.series_id ?? event.id;
  if (recurrence.freq === "none") {
    stmt.eventDeleteScheduledSeries.run(seriesId, event.id);
    return;
  }
  const existing = stmt.eventNextInSeries.get(seriesId, event.id);
  if (!existing) {
    if (event.status === "live") ensureNextOccurrence(event, now);
    return;
  }
  stmt.eventUpdateFollower.run(
    event.channel_id, event.embed_json, event.buttons_json, nextOccurrenceAt(event, recurrence, now),
    event.max_participants, event.registration_enabled, event.waitlist_enabled, event.event_role_id,
    event.reminders_json, event.recurrence_json, now, existing.id, event.guild_id,
  );
  recomputeReminders(stmt.eventGet.get(existing.id)!);
}

export function nextScheduledEvent(guildId: string, seriesId: string, excludeId = ""): EventRow | undefined {
  const row = stmt.eventNextInSeries.get(seriesId, excludeId);
  return row?.guild_id === guildId ? row : undefined;
}

export function transitionDueEvents(now: number, guildAllowed?: (guildId: string) => boolean): { changed: EventRow[]; created: EventRow[] } {
  const changed: EventRow[] = [];
  const created: EventRow[] = [];
  withTransaction(() => {
    for (const event of stmt.eventsDueLive.all(now)) {
      if (guildAllowed && !guildAllowed(event.guild_id)) continue;
      const result = stmt.eventFlipLive.run(now, now, event.id);
      if (Number(result.changes) === 0) continue;
      const updated: EventRow = { ...event, status: "live", started_at: event.started_at ?? now, updated_at: now };
      changed.push(updated);
      const follower = ensureNextOccurrence(updated, now);
      if (follower) created.push(follower);
    }
  });
  return { changed, created };
}

function intervalDays(recurrence: EventRecurrence): number {
  if (recurrence.freq === "daily") return 1;
  if (recurrence.freq === "weekly") return 7;
  if (recurrence.freq === "biweekly") return 14;
  return recurrence.interval;
}

export function eventCounts(eventId: string): EventCounts {
  const row = stmt.eventCounts.get(eventId)!;
  return { joined: row.joined, waitlist: row.waitlist };
}

export function getEvent(eventId: string): EventRow | undefined {
  return stmt.eventGet.get(eventId);
}

export function getEventInGuild(guildId: string, id: string): EventRow | undefined {
  return stmt.eventGetInGuild.get(id, guildId);
}

export function eventsByChannel(guildId: string, channelId: string): { id: string; event_role_id: string | null }[] {
  return stmt.eventsByChannel.all(guildId, channelId);
}

export function eventParticipants(eventId: string): ParticipantRow[] {
  return stmt.participantsOf.all(eventId);
}

export function guildNameFor(guildId: string): string | null {
  return stmt.guildName.get(guildId)?.name ?? null;
}

function countAchievementEventJoin(guildId: string, userId: string): void {
  try { recordAchievementMetric(guildId, userId, "events_joined", 1); }
  catch { /* прогресс достижений не должен ломать запись на событие */ }
}

export function joinEvent(eventId: string, userId: string, guildId: string): JoinResult {
  const lang = guildLang(guildId);
  return withTransaction(() => {
    const event = stmt.eventGet.get(eventId);
    if (!event || event.guild_id !== guildId) return { ok: false, error: eventsTr(lang, "notFound") };
    if (event.status !== "scheduled") return { ok: false, error: eventsTr(lang, event.status === "live" ? "evAlreadyLive" : "evRegClosed") };
    if (!event.registration_enabled) return { ok: false, error: eventsTr(lang, "evRegDisabled") };
    const existing = stmt.participantGet.get(eventId, userId);
    if (existing) return { ok: true, action: "already_joined", state: existing.waitlist ? "waitlisted" : "joined", counts: eventCounts(eventId) };
    const counts = eventCounts(eventId);
    const limitReached = event.max_participants > 0 && counts.joined >= event.max_participants;
    if (limitReached && !event.waitlist_enabled) return { ok: false, error: eventsTr(lang, "evFull") };
    stmt.participantInsert.run(eventId, userId, Date.now(), limitReached ? 1 : 0);
    if (!limitReached) countAchievementEventJoin(guildId, userId);
    return {
      ok: true,
      action: limitReached ? "waitlisted" : "joined",
      state: limitReached ? "waitlisted" : "joined",
      counts: { joined: counts.joined + (limitReached ? 0 : 1), waitlist: counts.waitlist + (limitReached ? 1 : 0) },
    };
  });
}

export function leaveEvent(eventId: string, userId: string, guildId: string): LeaveResult {
  const lang = guildLang(guildId);
  return withTransaction(() => {
    const event = stmt.eventGet.get(eventId);
    if (!event || event.guild_id !== guildId) return { ok: false, error: eventsTr(lang, "notFound") };
    if (event.status !== "scheduled" && event.status !== "live") return { ok: false, error: eventsTr(lang, "evRegClosed") };
    const row = stmt.participantGet.get(eventId, userId);
    if (!row) return { ok: true, action: "not_registered", promotedUserId: null, counts: eventCounts(eventId) };
    const counts = eventCounts(eventId);
    stmt.participantDelete.run(eventId, userId);
    let promotedUserId: string | null = null;
    if (!row.waitlist) promotedUserId = promoteFromWaitlist(event, counts.joined - 1);
    return {
      ok: true,
      action: row.waitlist ? "left_waitlist" : promotedUserId ? "promoted" : "left",
      promotedUserId,
      counts: {
        joined: counts.joined - (row.waitlist ? 0 : 1) + (promotedUserId ? 1 : 0),
        waitlist: counts.waitlist - (row.waitlist ? 1 : 0) - (promotedUserId ? 1 : 0),
      },
    };
  });
}

function promoteFromWaitlist(event: EventRow, joined: number): string | null {
  if (event.status !== "scheduled" && event.status !== "live") return null;
  if (!event.waitlist_enabled || event.max_participants <= 0) return null;
  if (joined >= event.max_participants) return null;
  const next = stmt.eventNextWaitlisted.get(event.id);
  if (!next) return null;
  stmt.participantPromote.run(event.id, next.user_id);
  countAchievementEventJoin(event.guild_id, next.user_id);
  return next.user_id;
}

export function removeParticipant(eventId: string, userId: string, guildId?: string): { promotedUserId: string | null; wasJoined: boolean } | null {
  return withTransaction(() => {
    const event = stmt.eventGet.get(eventId);
    if (!event || (guildId !== undefined && event.guild_id !== guildId)) return null;
    const row = stmt.participantGet.get(eventId, userId);
    if (!row) return null;
    const counts = eventCounts(event.id);
    stmt.participantDelete.run(eventId, userId);
    const promotedUserId = row.waitlist ? null : promoteFromWaitlist(event, counts.joined - 1);
    return { promotedUserId, wasJoined: !row.waitlist };
  });
}

export function removeParticipantFromGuild(guildId: string, userId: string): { eventId: string; promotedUserId: string | null }[] {
  return withTransaction(() => {
    const rows = stmt.eventsOfUserInGuild.all(guildId, userId);
    const results: { eventId: string; promotedUserId: string | null }[] = [];
    for (const row of rows) {
      const result = removeParticipant(row.event_id, userId);
      if (result) results.push({ eventId: row.event_id, promotedUserId: result.promotedUserId });
    }
    return results;
  });
}

export function claimReminder(reminderId: number, at: number): boolean {
  return stmt.reminderClaim.run(at, reminderId).changes === 1;
}

export function dueReminders(at: number): { id: number; event_id: string }[] {
  return stmt.remindersDue.all(at);
}

export function eventsMissingMessage(guildIds: readonly string[]): EventRow[] {
  if (!guildIds.length) return [];
  return stmt.eventsMissingMessageForGuilds.all(JSON.stringify(guildIds));
}

export function eventsWithMessage(guildIds: readonly string[]): (EventRow & { message_id: string })[] {
  if (!guildIds.length) return [];
  return stmt.eventsWithMessageForGuilds.all(JSON.stringify(guildIds));
}

export function insertEvent(guildId: string, input: EventInputDto): EventRow {
  const id = input.id ?? crypto.randomUUID();
  const now = Date.now();
  const startedAt = input.status === "live" ? now : null;
  const seriesId = input.recurrence.freq !== "none" ? id : null;
  return withTransaction(() => {
    stmt.eventInsert.run(id, guildId, input.channelId, input.messageId, seriesId, JSON.stringify(input.embed), JSON.stringify(input.buttons), input.scheduledAt, input.maxParticipants, input.registrationEnabled ? 1 : 0, input.waitlistEnabled ? 1 : 0, input.status, input.eventRoleId, JSON.stringify(input.reminders), JSON.stringify(input.recurrence), now, now, startedAt, null, null, null);
    const row = stmt.eventGet.get(id)!;
    recomputeReminders(row);
    if (row.status === "live") ensureNextOccurrence(row, now);
    return row;
  });
}

export function updateEvent(guildId: string, id: string, input: EventInputDto): EventRow | null {
  return withTransaction(() => {
    const current = stmt.eventGetInGuild.get(id, guildId);
    if (!current) return null;
    const now = Date.now();
    let startedAt = current.started_at;
    if (input.status === "live" && !startedAt) startedAt = now;
    else if (input.status === "scheduled") startedAt = null;
    let completedAt = current.completed_at;
    let cancelledAt = current.cancelled_at;
    let statsJson = current.stats_json;
    if (input.status === "completed" && current.status !== "completed") {
      completedAt = now;
      if (!startedAt) startedAt = now;
      statsJson = JSON.stringify(recordStats({ id: current.id, started_at: startedAt, max_participants: input.maxParticipants, created_at: current.created_at }, completedAt));
    } else if (input.status !== "completed" && current.status === "completed") {
      completedAt = null;
      statsJson = null;
    }
    if (input.status === "cancelled" && current.status !== "cancelled") cancelledAt = now;
    else if (input.status !== "cancelled" && current.status === "cancelled") cancelledAt = null;
    stmt.eventUpdate.run(input.channelId, input.messageId, JSON.stringify(input.embed), JSON.stringify(input.buttons), input.scheduledAt, input.maxParticipants, input.registrationEnabled ? 1 : 0, input.waitlistEnabled ? 1 : 0, input.status, input.eventRoleId, JSON.stringify(input.reminders), JSON.stringify(input.recurrence), now, startedAt, completedAt, cancelledAt, statsJson, id, guildId);
    const row = stmt.eventGet.get(id)!;
    recomputeReminders(row);
    syncNextOccurrence(row, now);
    return row;
  });
}

function recordStats(event: Pick<EventRow, "id" | "max_participants" | "created_at" | "started_at">, completedAt: number): Record<string, unknown> {
  const counts = eventCounts(event.id);
  return {
    registered: counts.joined + counts.waitlist,
    participants: counts.joined,
    waitlist: counts.waitlist,
    maxParticipants: event.max_participants,
    createdAt: event.created_at,
    startedAt: event.started_at ?? completedAt,
    completedAt,
  };
}

export function deleteEvent(guildId: string, id: string): { channelId: string; messageId: string | null; embed: EventEmbed } | null {
  return withTransaction(() => {
    const row = stmt.eventGetInGuild.get(id, guildId);
    if (!row) return null;
    stmt.eventDelete.run(id, guildId);
    return { channelId: row.channel_id, messageId: row.message_id, embed: parseEventEmbed(row.embed_json) };
  });
}

export function deleteEventsByGuild(guildId: string): number {
  return Number(stmt.eventDeleteByGuild.run(guildId).changes);
}

export function updateEventMessage(eventId: string, messageId: string) {
  stmt.eventUpdateMessage.run(messageId, Date.now(), eventId);
}

export function detachEventMessage(messageId: string) {
  stmt.eventDetachByMessage.run(Date.now(), messageId);
}

export async function applyEventRole(guildId: string, userId: string, roleId: string | null, add: boolean): Promise<void> {
  if (!roleId) return;
  try {
    const response = await discordFetch(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: add ? "PUT" : "DELETE" });
    if (!response.ok) logger.warn("[EVENTS] Не удалось изменить роль события", guildId, userId, add, response.status);
  } catch (error) {
    logger.warn("[EVENTS] Не удалось изменить роль события", guildId, userId, add, error);
  }
}

export function reminderContent(event: EventRow, guildName?: string | null): string {
  const embed = parseEventEmbed(event.embed_json);
  const at = Math.floor(event.scheduled_at / 1000);
  const guild = guildName === undefined ? stmt.guildName.get(event.guild_id)?.name : guildName;
  const lang = guildLang(event.guild_id);
  const serverPart = guild ? " " + eventsTr(lang, "onServer").replace("{s}", guild) : "";
  return `⏰ **${eventsTr(lang, "reminderTitle")}**${serverPart}
📌 **${embed.title ?? eventsTr(lang, "defaultEventWord")}**
🕒 <t:${at}:F> (<t:${at}:R>)`;
}

export async function sendReminderDm(userId: string, event: EventRow, guildName?: string | null, content?: string): Promise<DiscordDmResult | "skipped"> {
  if (!dmAllowed(userId, "dm_events")) return "skipped";
  return deliverDiscordDM(userId, content ?? reminderContent(event, guildName));
}

function eventEmoji(value: string) {
  const custom = value.match(/^<(a?):(\w+):(\d+)>$/);
  if (custom) return { animated: custom[1] === "a", name: custom[2], id: custom[3] };
  return value ? { name: value } : undefined;
}

export function eventButtonPayloads(eventId: string, buttons: readonly RenderedEventButton[]) {
  return buttons.map(button => {
    const emoji = eventEmoji(button.emoji);
    return {
      type: 2 as const,
      style: buttonStyleId(button.style),
      label: button.label,
      custom_id: `event:${button.key}:${eventId}`,
      disabled: Boolean(button.disabled),
      ...(emoji ? { emoji } : {}),
    };
  });
}

export function parseEventEmbed(raw: string | null | undefined): EventEmbed {
  return cleanEmbed(safeJson<unknown>(raw, {}));
}
export function parseEventButtons(raw: string | null | undefined): EventButton[] {
  const parsed = safeJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  const result: EventButton[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const value = entry as Record<string, unknown>;
    if (value.key !== "join" && value.key !== "leave") continue;
    const key = value.key;
    const fallback = key === "join" ? DEFAULT_EVENT_BUTTONS[0] : DEFAULT_EVENT_BUTTONS[1];
    const style = eventButtonStyles.find(candidate => candidate === value.style) ?? fallback.style;
    const order = typeof value.order === "number" && Number.isInteger(value.order) ? Math.max(1, Math.min(2, value.order)) : fallback.order;
    result.push({
      key,
      label: typeof value.label === "string" ? value.label.slice(0, 80) : fallback.label,
      emoji: typeof value.emoji === "string" ? value.emoji.slice(0, 64) : "",
      style,
      enabled: value.enabled !== false,
      order,
    });
  }
  return result;
}
function sanitizeReminders(value: unknown): number[] {
  return Array.isArray(value) ? [...new Set(value.filter((v): v is number => Number.isInteger(v) && v > 0 && v <= MAX_REMINDER_MINUTES))].slice(0, 10) : [];
}
export function parseEventReminders(raw: string | null | undefined): number[] {
  return sanitizeReminders(safeJson<unknown>(raw, []));
}
export function parseEventRecurrence(raw: unknown): EventRecurrence {
  const source = typeof raw === "string" ? safeJson<unknown>(raw, {}) : raw;
  const parsed = source && typeof source === "object" && !Array.isArray(source)
    ? source as { freq?: unknown; interval?: unknown }
    : {};
  const freq = recurrenceFrequencies.find(value => value === parsed.freq) ?? "none";
  const interval = Number.isInteger(parsed.interval) ? Math.max(1, Math.min(MAX_RECURRENCE_INTERVAL_DAYS, parsed.interval as number)) : 1;
  return { freq, interval };
}

export function renderableOf(row: EventRow): RenderableEvent {
  return { status: row.status, scheduledAt: row.scheduled_at, maxParticipants: row.max_participants, registrationEnabled: Boolean(row.registration_enabled), waitlistEnabled: Boolean(row.waitlist_enabled) };
}

export function renderEventEmbed(lang: Locale, event: RenderableEvent, embed: EventEmbed, counts: EventCounts): EventEmbedPayload {
  const tr = trFor(eventsTr, lang);
  const userFields: { name: string; value: string; inline: boolean }[] = (embed.fields ?? []).map(f => ({ name: f.name, value: f.value, inline: Boolean(f.inline) }));
  const added: typeof userFields = [];
  // Event date is rendered as a normal field; Discord's native timestamp is not used.
  if (embed.timestamp) {
    const unix = Math.floor(event.scheduledAt / 1000);
    added.push({ name: tr("fldDate"), value: `<t:${unix}:d> (<t:${unix}:R>)`, inline: true });
  }
  if (event.status !== "scheduled") added.push({ name: tr("fldStatus"), value: eventStatusMeta[event.status]?.label[lang] ?? event.status, inline: true });
  if (event.registrationEnabled || counts.joined > 0) added.push({ name: tr("fldParticipants"), value: event.maxParticipants > 0 ? tr("joinedOf", { a: String(counts.joined), b: String(event.maxParticipants) }) : String(counts.joined), inline: true });
  if (counts.waitlist > 0) added.push({ name: tr("fldWaitlist"), value: String(counts.waitlist), inline: true });
  const fields = [...userFields.slice(0, Math.max(0, 25 - added.length)), ...added];
  const content = {
    ...(embed.title ? { title: embed.title } : {}),
    ...(embed.description ? { description: embed.description } : {}),
    ...(Number.isInteger(embed.color) ? { color: embed.color } : {}),
    ...(embed.footer?.text ? { footer: { text: embed.footer.text } } : {}),
    ...(embed.author?.name ? { author: embed.author } : {}),
    ...(embed.thumbnail?.url ? { thumbnail: { url: embed.thumbnail.url } } : {}),
    ...(embed.image?.url ? { image: { url: embed.image.url } } : {}),
    ...(fields.length ? { fields } : {}),
  };
  // Generated fields win; user fields are trimmed first to stay under 6000.
  return toDiscordEmbed(fitEmbed(content, added.length));
}

export function renderEventButtons(event: RenderableEvent, buttons: EventButton[], counts: EventCounts): RenderedEventButton[] {
  const closed = event.status !== "scheduled" && event.status !== "live";
  const limitReached = event.maxParticipants > 0 && counts.joined >= event.maxParticipants;
  return buttons
    .toSorted((a, b) => a.order - b.order)
    .map(b => ({ ...b, disabled: !b.enabled || (b.key === "join" ? event.status !== "scheduled" || !event.registrationEnabled || (limitReached && !event.waitlistEnabled) : closed) }));
}

function cleanEmbed(value: unknown): EventEmbed {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  return { ...normalizeEmbedContent(v).content, timestamp: v.timestamp === true };
}

function cleanButtons(value: unknown): EventButton[] {
  const raw = Array.isArray(value) ? value : [];
  const defaults: Record<"join" | "leave", EventButton> = {
    join: { ...DEFAULT_EVENT_BUTTONS[0] },
    leave: { ...DEFAULT_EVENT_BUTTONS[1] },
  };
  const result = new Map<string, EventButton>();
  for (const entry of raw.slice(0, 10)) {
    const v = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const key = v.key === "join" || v.key === "leave" ? v.key : null;
    if (!key) continue;
    const fallback = defaults[key];
    const label = (typeof v.label === "string" ? v.label.trim() : "") || fallback.label;
    const style: EventButton["style"] = eventButtonStyles.find(value => value === v.style) ?? fallback.style;
    const order = Number.isInteger(v.order) ? Math.max(1, Math.min(2, Number(v.order))) : fallback.order;
    result.set(key, { key, label: label.slice(0, 80), emoji: (typeof v.emoji === "string" ? v.emoji.trim() : "").slice(0, 64), style, enabled: v.enabled !== false, order });
  }
  return [result.get("join") ?? defaults.join, result.get("leave") ?? defaults.leave];
}
