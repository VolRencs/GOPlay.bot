import { stmt } from "../../db/statements.ts";
import type { EventGuildParticipantRow } from "../../db/rows.ts";
import { safeJson } from "../json.ts";
import { parseEventButtons, parseEventEmbed, parseEventRecurrence, parseEventReminders } from "./embed.ts";
import type { EventCounts, EventRow } from "./types.ts";
import type { EventViewDto } from "../../contracts/events.ts";

function toEventViewBase(row: EventRow): Omit<EventViewDto, "counts" | "participants"> {
  return {
    id: row.id, guildId: row.guild_id, channelId: row.channel_id, messageId: row.message_id,
    embed: parseEventEmbed(row.embed_json), buttons: parseEventButtons(row.buttons_json),
    scheduledAt: row.scheduled_at, maxParticipants: row.max_participants,
    registrationEnabled: Boolean(row.registration_enabled), waitlistEnabled: Boolean(row.waitlist_enabled),
    status: row.status, eventRoleId: row.event_role_id,
    reminders: parseEventReminders(row.reminders_json), recurrence: parseEventRecurrence(row.recurrence_json),
    createdAt: row.created_at, updatedAt: row.updated_at, startedAt: row.started_at,
    completedAt: row.completed_at, cancelledAt: row.cancelled_at,
    stats: safeJson<Record<string, unknown> | null>(row.stats_json, null),
  };
}

function assembleEventViews(rows: EventRow[], participantRows: EventGuildParticipantRow[]): EventViewDto[] {
  if (!rows.length) return [];
  const counts = new Map<string, EventCounts>();
  const participants = new Map<string, { userId: string; joinedAt: number; waitlist: boolean }[]>();
  for (const p of participantRows) {
    let list = participants.get(p.eventId);
    if (!list) { list = []; participants.set(p.eventId, list); }
    list.push({ userId: p.userId, joinedAt: p.joinedAt, waitlist: Boolean(p.waitlist) });
    const count = counts.get(p.eventId) ?? { joined: 0, waitlist: 0 };
    if (p.waitlist) count.waitlist += 1;
    else count.joined += 1;
    counts.set(p.eventId, count);
  }
  return rows.map(row => ({
    ...toEventViewBase(row),
    counts: counts.get(row.id) ?? { joined: 0, waitlist: 0 },
    participants: participants.get(row.id) ?? [],
  }));
}

export function listEvents(guildId: string): EventViewDto[] {
  return assembleEventViews(stmt.eventList.all(guildId), stmt.eventParticipantsByGuild.all(guildId));
}

export function listEventsPage(guildId: string, limit: number, offset: number): { events: EventViewDto[]; total: number } {
  const rows = stmt.eventListPage.all(guildId, limit, offset);
  const total = stmt.eventCount.get(guildId)?.total ?? 0;
  const participantRows = rows.length ? stmt.eventParticipantsByEventIds.all(JSON.stringify(rows.map(row => row.id))) : [];
  return { events: assembleEventViews(rows, participantRows), total };
}
