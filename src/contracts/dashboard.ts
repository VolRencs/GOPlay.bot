import type { CustomEmoji } from "goemoji/discord";
import type { ButtonStyleName } from "../lib/constants.ts";
import type { Locale } from "./locales.ts";
import type { GuildAchievementsDto, RankCardId } from "./achievements.ts";
import type { ParseResult } from "../lib/json.ts";
import type { ThemeId } from "../lib/themes.ts";
import { field, parseSchema } from "./fields.ts";

export type ChannelKind = "text" | "voice" | "category";
export type Channel = { id: string; name: string; kind: ChannelKind };
type Role = { id: string; name: string };
export type ServerEmoji = CustomEmoji & { value: string };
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

export const SETTINGS_KEYS = ["achievements", "autorole", "lang", "levels", "logging", "music", "tempchannels", "welcome"] as const;

export type SettingsKey = (typeof SETTINGS_KEYS)[number];

export const guildEndpoint = (guildId: string, path: string): string => `/api/guilds/${guildId}/${path}`;

export const settingsEndpoint = (guildId: string, key: SettingsKey): string => guildEndpoint(guildId, key);

export type LangCode = Locale;

const langField = field.enumOf(["ru", "en"] as const, "Некорректный язык.");

export function parseLangInput(body: unknown): ParseResult<LangCode> {
  const parsed = parseSchema(body, { lang: langField }, "Некорректный язык.");
  return parsed.ok ? { ok: true, value: parsed.value.lang } : parsed;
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
  section: string;
  summary: string;
  createdAt: number;
};

export type AuditListDto = { entries: AuditEntryDto[]; total: number };

export type AuditEntrySource = {
  id: number;
  user_name: string;
  section: string;
  summary: string;
  created_at: number;
};

export function toAuditDto(row: AuditEntrySource): AuditEntryDto {
  return { id: row.id, userName: row.user_name, section: row.section, summary: row.summary, createdAt: row.created_at };
}

export type UserPreferencesDto = {
  theme: ThemeId;
  dmLevels: boolean;
  dmEvents: boolean;
  dmAppeals: boolean;
  rankCard: RankCardId;
};

export type ProfileData = {
  levels: { guildId: string; guildName: string; xp: number; level: number; messages: number; voiceSeconds: number; rank: number }[];
  activity: { guildId: string; guildName: string; messages: number }[];
  moderation: { id: number; guildId: string; guildName: string; type: string; reason: string | null; createdAt: number }[];
  appeals: { id: number; guildId: string; guildName: string; number: number; type: string; status: string; reason: string; moderatorComment: string | null; createdAt: number; updatedAt: number }[];
  events: { id: string; guildId: string; guildName: string; title: string; scheduledAt: number; status: string; waitlist: boolean }[];
  achievements: GuildAchievementsDto[];
  rankCard: RankCardId;
  unlockedCards: RankCardId[];
};

const buttonColorOptions: Record<ButtonStyleName, string> = { primary: "Синяя", secondary: "Серая", success: "Зелёная", danger: "Красная" };
export const buttonColorOptionsList: { value: ButtonStyleName; label: string }[] = (Object.keys(buttonColorOptions) as ButtonStyleName[]).map(value => ({ value, label: buttonColorOptions[value] }));

export function channelOptions(channels: Channel[], emptyLabel: string) {
  return [{ value: "", label: emptyLabel }, ...channels.map(c => ({ value: c.id, label: `# ${c.name}` }))];
}

export type AccountAccess =
  | { authenticated: false; allowed: false; isAdmin: false }
  | { authenticated: true; discordId: string; image: string | null; allowed: boolean; isAdmin: boolean };
