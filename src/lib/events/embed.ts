import { safeJson } from "../json.ts";
import { buttonStyleId } from "../constants.ts";
import { fitEmbed, normalizeEmbedContent, toDiscordEmbed } from "../../contracts/embeds.ts";
import { eventStatusMeta } from "../labels.ts";
import type { Locale } from "../i18n/core.ts";
import { eventsTr, trFor } from "../i18n/bot.ts";
import {
  DEFAULT_EVENT_BUTTONS, MAX_RECURRENCE_INTERVAL_DAYS, MAX_REMINDER_MINUTES, eventButtonStyles, recurrenceFrequencies,
  type EventButton, type EventCounts, type EventEmbed, type EventEmbedPayload,
  type EventRecurrence, type EventRow, type RenderableEvent, type RenderedEventButton,
} from "./types.ts";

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
    const fallback = DEFAULT_EVENT_BUTTONS.find(button => button.key === key) ?? DEFAULT_EVENT_BUTTONS[0];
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
export function sanitizeReminders(value: unknown): number[] {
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

export function cleanEmbed(value: unknown): EventEmbed {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  return { ...normalizeEmbedContent(v).content, timestamp: v.timestamp === true };
}

export function cleanButtons(value: unknown): EventButton[] {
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
