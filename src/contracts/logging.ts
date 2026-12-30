import type { Bi } from "../lib/i18n.ts";

export type LogType =
  | "member_join" | "member_leave" | "member_roles" | "member_ban" | "member_unban"
  | "member_kick" | "member_timeout" | "member_warn" | "member_warn_clear"
  | "message_delete" | "message_edit" | "message_purge"
  | "channel_create" | "channel_delete" | "automod";

export type LogGroupKey = "members" | "messages" | "channels" | "moderation";
export type RoleSnapshot = { id: string };
type AttachmentSnapshot = { name: string; url: string };

export type LogEvent = {
  type: LogType;
  guildId: string;
  at?: number;
  actorId?: string | null;
  targetId?: string | null;
  targetName?: string | null;
  targetAvatar?: string | null;
  targetIsChannel?: boolean;
  channelId?: string | null;
  channelName?: string | null;
  messageId?: string | null;
  reason?: string | null;
  content?: string | null;
  before?: string | null;
  after?: string | null;
  attachments?: readonly AttachmentSnapshot[];
  rolesAdded?: readonly RoleSnapshot[];
  rolesRemoved?: readonly RoleSnapshot[];
  roles?: readonly RoleSnapshot[];
  count?: number;
  all?: boolean;
  timeoutSeconds?: number | null;
  expiresAt?: number | null;
  accountCreatedAt?: number | null;
  joinedAt?: number | null;
  memberCount?: number | null;
  automodRule?: string | null;
  automodSource?: "bot" | "discord" | null;
  automodAction?: string | null;
  automodKeyword?: string | null;
  automodDeleted?: number | null;
  automodFailed?: boolean;
};

type LogDefinition = {
  group: LogGroupKey;
  title: Bi;
  color: number;
};

export const LOG_GROUPS: readonly { key: LogGroupKey; title: Bi }[] = [
  { key: "members", title: { ru: "Участники", en: "Members" } },
  { key: "messages", title: { ru: "Сообщения", en: "Messages" } },
  { key: "channels", title: { ru: "Каналы", en: "Channels" } },
  { key: "moderation", title: { ru: "Модерация", en: "Moderation" } },
];

export const LOG_DEFS = {
  member_join: { group: "members", title: { ru: "Участник присоединился", en: "Member joined" }, color: 0x57f287 },
  member_leave: { group: "members", title: { ru: "Участник покинул сервер", en: "Member left" }, color: 0x747f8d },
  member_roles: { group: "members", title: { ru: "Роли участника изменены", en: "Member roles changed" }, color: 0x5865f2 },
  member_ban: { group: "members", title: { ru: "Участник забанен", en: "Member banned" }, color: 0xed4245 },
  member_unban: { group: "members", title: { ru: "Участник разбанен", en: "Member unbanned" }, color: 0x57f287 },
  member_kick: { group: "members", title: { ru: "Участник исключён", en: "Member kicked" }, color: 0xed4245 },
  member_timeout: { group: "members", title: { ru: "Тайм-аут изменён", en: "Timeout changed" }, color: 0xfaa61a },
  member_warn: { group: "members", title: { ru: "Предупреждение выдано", en: "Warning issued" }, color: 0xfaa61a },
  member_warn_clear: { group: "members", title: { ru: "Предупреждения сняты", en: "Warnings cleared" }, color: 0xfaa61a },
  message_delete: { group: "messages", title: { ru: "Сообщение удалено", en: "Message deleted" }, color: 0xed4245 },
  message_edit: { group: "messages", title: { ru: "Сообщение изменено", en: "Message edited" }, color: 0xfaa61a },
  message_purge: { group: "messages", title: { ru: "Сообщения очищены", en: "Messages purged" }, color: 0xed4245 },
  channel_create: { group: "channels", title: { ru: "Канал создан", en: "Channel created" }, color: 0x57f287 },
  channel_delete: { group: "channels", title: { ru: "Канал удалён", en: "Channel deleted" }, color: 0xed4245 },
  automod: { group: "moderation", title: { ru: "Автомодерация", en: "AutoMod" }, color: 0xeb459e },
} as const satisfies Record<LogType, LogDefinition>;

export const LOG_TYPES = Object.keys(LOG_DEFS) as LogType[];

export function defaultLogCategories(): Record<LogType, boolean> {
  return Object.fromEntries(LOG_TYPES.map(type => [type, true])) as Record<LogType, boolean>;
}

export function logGroupEvents(group: LogGroupKey): LogType[] {
  return LOG_TYPES.filter(type => LOG_DEFS[type].group === group);
}

import type { ParseResult } from "../lib/json.ts";
import { field, parseSchema } from "./fields.ts";

export type LoggingDto = {
  channelId: string | null;
  categories: Record<LogType, boolean>;
};

export const loggingDefaults: LoggingDto = {
  channelId: null,
  categories: defaultLogCategories(),
};

export function fromDto(dto: { channelId?: string | null; categories?: Partial<Record<LogType, boolean>> }): LoggingDto {
  return {
    channelId: dto.channelId ?? null,
    categories: Object.fromEntries(LOG_TYPES.map(type => [type, typeof dto.categories?.[type] === "boolean" ? dto.categories[type] : loggingDefaults.categories[type]])) as Record<LogType, boolean>,
  };
}

const loggingSchema = {
  channelId: field.snowflakeOrNull("Некорректный канал"),
  categories: field.custom<LoggingDto["categories"]>(value => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, error: "Некорректные категории" };
    const raw = value as Record<string, unknown>;
    const categories = Object.fromEntries(LOG_TYPES.flatMap(type => typeof raw[type] === "boolean" ? [[type, raw[type]]] : []));
    return { ok: true, value: fromDto({ categories }).categories };
  }),
};

export function parseLoggingInput(body: unknown): ParseResult<LoggingDto> {
  return parseSchema(body, loggingSchema, "Некорректный канал");
}
