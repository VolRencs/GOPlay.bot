import { withTransaction } from "../../db/database.ts";
import { discordFetch, sendDiscordDM } from "../discord-api.ts";
import { dmAllowed, stmt } from "../../db/statements.ts";
import type { EventGuildParticipantRow } from "../../db/rows.ts";
import { logger } from "../logger.ts";
import { eventsTr, guildLang } from "../i18n/bot.ts";
import { DAY_MS, clampNumber } from "../constants.ts";
import { isSnowflake } from "../ids.ts";
import { parseFlag, safeJson } from "../json.ts";
import { cleanButtons, cleanEmbed, parseEventButtons, parseEventEmbed, parseEventRecurrence, parseEventReminders, sanitizeReminders } from "./embed.ts";
import {
  MAX_PARTICIPANTS_LIMIT, eventStatuses,
  type EventCounts, type EventEmbed, type EventRecurrence, type EventRow, type EventStatus,
  type JoinResult, type LeaveResult, type ParticipantRow,
} from "./types.ts";
import type { EventInputDto, EventViewDto } from "../../contracts/events.ts";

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

function ensureNextOccurrence(event: EventRow, now: number): EventRow | null {
  const recurrence = parseEventRecurrence(event.recurrence_json);
  if (recurrence.freq === "none") return null;
  const seriesId = event.series_id ?? event.id;
  if (stmt.eventNextInSeries.get(seriesId)) return null;
  const step = intervalDays(recurrence) * DAY_MS;
  const steps = Math.max(1, Math.floor((now - event.scheduled_at) / step) + 1);
  const nextScheduledAt = event.scheduled_at + steps * step;
  const id = crypto.randomUUID();
  const at = Date.now();
  stmt.eventInsert.run(id, event.guild_id, event.channel_id, null, seriesId, event.embed_json, event.buttons_json, nextScheduledAt, event.max_participants, event.registration_enabled, event.waitlist_enabled, "scheduled", event.event_role_id, event.reminders_json, event.recurrence_json, at, at, null, null, null, null);
  const follower = stmt.eventGet.get(id)!;
  recomputeReminders(follower);
  return follower;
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
    if (row.status === "live") ensureNextOccurrence(row, now);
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

export async function sendReminderDm(userId: string, event: EventRow, guildName?: string | null, content?: string): Promise<boolean> {
  if (!dmAllowed(userId, "dm_events")) return false;
  return sendDiscordDM(userId, content ?? reminderContent(event, guildName));
}
