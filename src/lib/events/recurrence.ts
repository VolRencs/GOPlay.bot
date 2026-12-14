import { withTransaction } from "../../db/database.ts";
import { DAY_MS } from "../constants.ts";
import { stmt } from "../../db/statements.ts";
import { parseEventRecurrence, parseEventReminders } from "./embed.ts";
import type { EventRecurrence, EventRow } from "./types.ts";

export function recomputeReminders(event: EventRow): void {
  stmt.reminderDeleteUnsent.run(event.id);
  if (event.status === "completed" || event.status === "cancelled") return;
  const now = Date.now();
  const offsets = parseEventReminders(event.reminders_json);
  for (const offset of offsets) {
    const dueAt = event.scheduled_at - offset * 60_000;
    if (dueAt > now) stmt.reminderInsert.run(event.id, dueAt);
  }
}

export function ensureNextOccurrence(event: EventRow, now: number): EventRow | null {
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
