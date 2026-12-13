import type { ServerEmoji as GoEmoji } from "goemoji";
import { jsonError, type ParseResult } from "../lib/json.ts";

export type Channel = { id: string; name: string };
export type Role = { id: string; name: string };
export type ServerEmoji = GoEmoji & { value: string };
type ServerStats = { members: number | null; online: number | null };
type ServerIdentity = { name: string; icon: string | null };

export type ResourcesGet = {
  channels: Channel[];
  voiceChannels: Channel[];
  categories: Channel[];
  roles: Role[];
  emojis: ServerEmoji[];
  server: ServerIdentity;
  stats: ServerStats;
};

export type StatsGet = {
  points: { label: string; messages: number }[];
  totals: { joins: number; leaves: number; messages: number; moderation: number };
  moderation: { type: string; label: string; count: number }[];
  topChannels: { id: string; name: string; messages: number }[];
  topUsers: { id: string; name: string; messages: number }[];
  peakHour: { day: string; hour: number; messages: number } | null;
};

export type { EmbedField, EmbedPayload } from "./embeds.ts";

export const SETTINGS_ENDPOINTS = {
  autorole: "autorole",
  lang: "lang",
  levels: "levels",
  logging: "logging",
  music: "music",
  tempchannels: "tempchannels",
  welcome: "welcome",
} as const;

export type SettingsKey = keyof typeof SETTINGS_ENDPOINTS;

export const guildEndpoint = (guildId: string, path: string): string => `/api/guilds/${guildId}/${path}`;

export const settingsEndpoint = (guildId: string, key: SettingsKey): string => guildEndpoint(guildId, SETTINGS_ENDPOINTS[key]);

export type LangCode = "ru" | "en";
export type LangDto = { lang: LangCode };

export function parseLangInput(body: unknown): ParseResult<LangCode> {
  const value = body as Partial<LangDto> | null;
  if (value?.lang !== "ru" && value?.lang !== "en") return { ok: false, response: jsonError("Некорректный язык.") };
  return { ok: true, value: value.lang };
}

export type AdminGuildDto = {
  id: string;
  name: string;
  messages: number;
  panels: number;
  events: number;
};

export type AdminDataDto = {
  online: boolean;
  uptimeMs: number | null;
  guildCount: number;
  messages7d: number;
  moderation7d: number;
  members: number | null;
  guilds: AdminGuildDto[];
};

type AuditEntryDto = {
  id: number;
  userName: string;
  actorAccountId: string | null;
  section: string;
  summary: string;
  createdAt: number;
};

export type AuditListDto = { entries: AuditEntryDto[]; total: number };

export type AuditEntrySource = {
  id: number;
  user_name: string;
  actor_account_id: string | null;
  section: string;
  summary: string;
  created_at: number;
};

export function toAuditDto(row: AuditEntrySource): AuditEntryDto {
  return { id: row.id, userName: row.user_name, actorAccountId: row.actor_account_id, section: row.section, summary: row.summary, createdAt: row.created_at };
}
