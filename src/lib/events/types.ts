import type { DiscordEmbed, EmbedContent } from "../../contracts/embeds.ts";
import { BUTTON_STYLE_IDS, type ButtonStyleName } from "../constants.ts";

export const eventStatuses = ["scheduled", "live", "completed", "cancelled"] as const;
export type EventStatus = (typeof eventStatuses)[number];
export const eventButtonStyles = Object.keys(BUTTON_STYLE_IDS) as ButtonStyleName[];
export type EventButtonStyle = ButtonStyleName;
export const recurrenceFrequencies = ["none", "daily", "weekly", "biweekly", "custom"] as const;
export type RecurrenceFrequency = (typeof recurrenceFrequencies)[number];

export type EventEmbed = EmbedContent & { timestamp?: boolean };
export type EventEmbedPayload = DiscordEmbed;
export type EventButton = { key: "join" | "leave"; label: string; emoji: string; style: EventButtonStyle; enabled: boolean; order: number };
export const DEFAULT_EVENT_BUTTONS = [
  { key: "join", label: "Участвовать", emoji: "✅", style: "primary", enabled: true, order: 1 },
  { key: "leave", label: "Отказаться", emoji: "❌", style: "danger", enabled: true, order: 2 },
] as const satisfies readonly EventButton[];
export type EventRecurrence = { freq: RecurrenceFrequency; interval: number };

export type EventRow = {
  id: string; guild_id: string; channel_id: string; message_id: string | null;
  series_id: string | null; embed_json: string; buttons_json: string;
  scheduled_at: number; max_participants: number;
  registration_enabled: number; waitlist_enabled: number; status: EventStatus;
  event_role_id: string | null; reminders_json: string; recurrence_json: string;
  created_at: number; updated_at: number; started_at: number | null;
  completed_at: number | null; cancelled_at: number | null; stats_json: string | null;
};
export type ParticipantRow = { event_id: string; user_id: string; joined_at: number; waitlist: number };
export type EventCounts = { joined: number; waitlist: number };

export const MAX_REMINDER_MINUTES = 525_600;
export const MAX_PARTICIPANTS_LIMIT = 100_000;
export const MAX_RECURRENCE_INTERVAL_DAYS = 365;

export type RenderableEvent = { status: EventStatus; scheduledAt: number; maxParticipants: number; registrationEnabled: boolean; waitlistEnabled: boolean };

export type RenderedEventButton = EventButton & { disabled: boolean };

type JoinOutcome = "joined" | "waitlisted" | "already_joined";
export type JoinResult = { ok: true; action: JoinOutcome; state: "joined" | "waitlisted"; counts: EventCounts } | { ok: false; error: string };

type LeaveOutcome = "left" | "left_waitlist" | "promoted" | "not_registered";
export type LeaveResult = { ok: true; action: LeaveOutcome; promotedUserId: string | null; counts: EventCounts } | { ok: false; error: string };
