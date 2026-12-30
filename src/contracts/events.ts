import type { DiscordEmbed, EmbedContent, EmbedField } from "./embeds.ts";
import { asEmbedFields } from "./embeds.ts";
import { asBoolean, asNumber, asString } from "../lib/json.ts";
import { BRAND_ACCENT, colorNumberToHex, hexToColorNumber } from "../lib/colors.ts";
import { BUTTON_STYLE_IDS, type ButtonStyleName } from "../lib/constants.ts";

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


type EventContentDto = {
  channelId: string;
  messageId: string | null;
  embed: EventEmbed;
  buttons: EventButton[];
  scheduledAt: number;
  maxParticipants: number;
  registrationEnabled: boolean;
  waitlistEnabled: boolean;
  status: EventStatus;
  eventRoleId: string | null;
  reminders: number[];
  recurrence: EventRecurrence;
};

export type EventInputDto = EventContentDto & { id?: string };

export type EventViewDto = Omit<EventContentDto, "messageId"> & {
  id: string;
  stats: Record<string, unknown> | null;
  counts: EventCounts;
  participants: { userId: string; joinedAt: number; waitlist: boolean }[];
};

export type EventListItemDto = Omit<EventViewDto, "participants"> & {
  participants: (EventViewDto["participants"][number] & { name: string | null })[];
};

export type EventListDto = { events: EventListItemDto[]; total: number };

export type EventDraft = {
  channelId: string;
  scheduledAt: string;
  maxParticipants: number;
  registrationEnabled: boolean;
  waitlistEnabled: boolean;
  status: EventStatus;
  eventRoleId: string;
  reminders: string;
  recurrenceFreq: RecurrenceFrequency;
  recurrenceInterval: number;
  title: string;
  description: string;
  color: string;
  footer: string;
  timestamp: boolean;
  thumbnail: string;
  image: string;
  fields: EmbedField[];
  joinLabel: string;
  joinEmoji: string;
  joinStyle: EventButtonStyle;
  joinEnabled: boolean;
  leaveLabel: string;
  leaveEmoji: string;
  leaveStyle: EventButtonStyle;
  leaveEnabled: boolean;
};

export type EventFormState = { editingId: string | null; draft: EventDraft };

const [JOIN_DEFAULT, LEAVE_DEFAULT] = DEFAULT_EVENT_BUTTONS;
const isEventStatus = (value: string): value is EventStatus => (eventStatuses as readonly string[]).includes(value);
const isRecurrenceFrequency = (value: string): value is RecurrenceFrequency => (recurrenceFrequencies as readonly string[]).includes(value);
const isButtonStyle = (value: string): value is EventButtonStyle => (eventButtonStyles as readonly string[]).includes(value);
const isHexColor = (value: string): boolean => /^#[0-9a-f]{6}$/i.test(value);

export const parseReminderInput = (value: string): number[] =>
  value.split(",").map(part => Number(part.trim())).filter(part => Number.isInteger(part) && part > 0).slice(0, 10);
export const nonEmptyFields = (fields: EmbedField[]): EmbedField[] => fields.filter(field => field.name.trim() && field.value.trim());

export function toLocalInput(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const defaultEventDraft = (): EventDraft => ({
  channelId: "",
  scheduledAt: toLocalInput(Date.now() + 3_600_000),
  maxParticipants: 0,
  registrationEnabled: true,
  waitlistEnabled: true,
  status: "scheduled",
  eventRoleId: "",
  reminders: "",
  recurrenceFreq: "none",
  recurrenceInterval: 7,
  title: "",
  description: "",
  color: BRAND_ACCENT,
  footer: "",
  timestamp: true,
  thumbnail: "",
  image: "",
  fields: [],
  joinLabel: JOIN_DEFAULT.label,
  joinEmoji: JOIN_DEFAULT.emoji,
  joinStyle: JOIN_DEFAULT.style,
  joinEnabled: JOIN_DEFAULT.enabled,
  leaveLabel: LEAVE_DEFAULT.label,
  leaveEmoji: LEAVE_DEFAULT.emoji,
  leaveStyle: LEAVE_DEFAULT.style,
  leaveEnabled: LEAVE_DEFAULT.enabled,
});

export const emptyEventForm = (): EventFormState => ({ editingId: null, draft: defaultEventDraft() });

export function eventDraftFromItem(event: EventListItemDto): EventDraft {
  const join = event.buttons.find(button => button.key === "join");
  const leave = event.buttons.find(button => button.key === "leave");
  return {
    channelId: event.channelId,
    scheduledAt: toLocalInput(event.scheduledAt),
    maxParticipants: event.maxParticipants,
    registrationEnabled: event.registrationEnabled,
    waitlistEnabled: event.waitlistEnabled,
    status: event.status,
    eventRoleId: event.eventRoleId ?? "",
    reminders: event.reminders.join(", "),
    recurrenceFreq: event.recurrence.freq,
    recurrenceInterval: event.recurrence.interval,
    title: event.embed.title ?? "",
    description: event.embed.description ?? "",
    color: colorNumberToHex(event.embed.color),
    footer: event.embed.footer?.text ?? "",
    timestamp: Boolean(event.embed.timestamp),
    thumbnail: event.embed.thumbnail?.url ?? "",
    image: event.embed.image?.url ?? "",
    fields: (event.embed.fields ?? []).map(field => ({ name: field.name, value: field.value, inline: Boolean(field.inline) })),
    joinLabel: join?.label ?? JOIN_DEFAULT.label,
    joinEmoji: join?.emoji ?? JOIN_DEFAULT.emoji,
    joinStyle: join?.style ?? JOIN_DEFAULT.style,
    joinEnabled: join?.enabled ?? true,
    leaveLabel: leave?.label ?? LEAVE_DEFAULT.label,
    leaveEmoji: leave?.emoji ?? LEAVE_DEFAULT.emoji,
    leaveStyle: leave?.style ?? LEAVE_DEFAULT.style,
    leaveEnabled: leave?.enabled ?? true,
  };
}

export function eventFormFromDraft(saved: Record<string, unknown>, current: EventFormState): EventFormState | null {
  if (!Object.keys(saved).some(key => key !== "editingId")) return null;
  const restoredEditingId = asString(saved.editingId) || null;
  const savedStatus = asString(saved.status, "scheduled");
  const savedFreq = asString(saved.recurrenceFreq, "none");
  const savedJoinStyle = asString(saved.joinStyle, JOIN_DEFAULT.style);
  const savedLeaveStyle = asString(saved.leaveStyle, LEAVE_DEFAULT.style);
  const savedColor = asString(saved.color, BRAND_ACCENT);
  const draft = current.draft;
  return {
    editingId: restoredEditingId,
    draft: {
      channelId: asString(saved.channelId, draft.channelId),
      scheduledAt: asString(saved.scheduledAt, draft.scheduledAt),
      maxParticipants: asNumber(saved.maxParticipants, draft.maxParticipants),
      registrationEnabled: asBoolean(saved.registrationEnabled, draft.registrationEnabled),
      waitlistEnabled: asBoolean(saved.waitlistEnabled, draft.waitlistEnabled),
      status: isEventStatus(savedStatus) ? savedStatus : draft.status,
      eventRoleId: asString(saved.eventRoleId),
      reminders: asString(saved.reminders),
      recurrenceFreq: isRecurrenceFrequency(savedFreq) ? savedFreq : draft.recurrenceFreq,
      recurrenceInterval: asNumber(saved.recurrenceInterval, draft.recurrenceInterval),
      title: asString(saved.title),
      description: asString(saved.description),
      color: isHexColor(savedColor) ? savedColor : draft.color,
      footer: asString(saved.footer),
      timestamp: asBoolean(saved.timestamp, false),
      thumbnail: asString(saved.thumbnail),
      image: asString(saved.image),
      fields: asEmbedFields(saved.fields),
      joinLabel: asString(saved.joinLabel, draft.joinLabel),
      joinEmoji: asString(saved.joinEmoji, draft.joinEmoji),
      joinStyle: isButtonStyle(savedJoinStyle) ? savedJoinStyle : draft.joinStyle,
      joinEnabled: asBoolean(saved.joinEnabled, true),
      leaveLabel: asString(saved.leaveLabel, draft.leaveLabel),
      leaveEmoji: asString(saved.leaveEmoji, draft.leaveEmoji),
      leaveStyle: isButtonStyle(savedLeaveStyle) ? savedLeaveStyle : draft.leaveStyle,
      leaveEnabled: asBoolean(saved.leaveEnabled, true),
    },
  };
}

export function eventPayloadFromDraft(
  draft: EventDraft,
  options: { id?: string; statusOverride?: EventStatus; scheduledAt: number },
): Record<string, unknown> {
  return {
    ...(options.id ? { id: options.id } : {}),
    channelId: draft.channelId,
    scheduledAt: options.scheduledAt,
    maxParticipants: draft.maxParticipants,
    registrationEnabled: draft.registrationEnabled,
    waitlistEnabled: draft.waitlistEnabled,
    status: options.statusOverride ?? draft.status,
    eventRoleId: draft.eventRoleId || null,
    reminders: parseReminderInput(draft.reminders),
    recurrence: { freq: draft.recurrenceFreq, interval: draft.recurrenceInterval },
    payload: {
      title: draft.title,
      description: draft.description,
      color: hexToColorNumber(draft.color),
      footer: { text: draft.footer },
      thumbnail: { url: draft.thumbnail },
      image: { url: draft.image },
      fields: nonEmptyFields(draft.fields).map(field => ({ name: field.name, value: field.value, inline: field.inline })),
      timestamp: draft.timestamp,
    },
    buttons: [
      { key: "join", label: draft.joinLabel, emoji: draft.joinEmoji, style: draft.joinStyle, enabled: draft.joinEnabled, order: 1 },
      { key: "leave", label: draft.leaveLabel, emoji: draft.leaveEmoji, style: draft.leaveStyle, enabled: draft.leaveEnabled, order: 2 },
    ],
  };
}
