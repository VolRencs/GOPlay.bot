import { clampNumber } from "../constants.ts";
import { isSnowflake } from "../ids.ts";
import { parseFlag } from "../json.ts";
import { cleanButtons, cleanEmbed, parseEventRecurrence, sanitizeReminders } from "./embed.ts";
import { MAX_PARTICIPANTS_LIMIT, eventStatuses, type EventRecurrence, type EventStatus } from "./types.ts";
import type { EventInputDto } from "../../contracts/events.ts";

export function clampEventInput(input: Record<string, unknown>): EventInputDto | { error: string } {
  if (!input || typeof input !== "object") return { error: "Некорректные данные события." };
  const channelId = typeof input.channelId === "string" ? input.channelId : "";
  if (!isSnowflake(channelId)) return { error: "Выберите канал для события." };
  const scheduledAt = Number(input.scheduledAt);
  if (!Number.isSafeInteger(scheduledAt) || scheduledAt <= 0 || scheduledAt > 8_640_000_000_000_000) return { error: "Укажите дату и время события." };
  const status: EventStatus | undefined = input.status === undefined ? "scheduled" : eventStatuses.find(value => value === input.status);
  if (!status) return { error: "Некорректный статус события." };
  const maxParticipants = clampNumber(input.maxParticipants, 0, 0, MAX_PARTICIPANTS_LIMIT, "integer");
  const eventRoleId = input.eventRoleId === undefined || input.eventRoleId === null || input.eventRoleId === ""
    ? null
    : typeof input.eventRoleId === "string" && isSnowflake(input.eventRoleId) ? input.eventRoleId : undefined;
  if (eventRoleId === undefined) return { error: "Некорректная роль события." };
  const reminders = sanitizeReminders(input.reminders);
  const recurrence: EventRecurrence = parseEventRecurrence(typeof input.recurrence === "object" && input.recurrence !== null ? JSON.stringify(input.recurrence) : null);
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
