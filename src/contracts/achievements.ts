import type { ParseResult } from "../lib/json.ts";
import { field, fieldError, parseSchema } from "./fields.ts";

export const ACHIEVEMENT_SERIES_KEYS = ["messages", "voice", "levels", "events", "appeals", "music"] as const;
export type AchievementSeriesKey = (typeof ACHIEVEMENT_SERIES_KEYS)[number];

export const RANK_CARD_IDS = ["classic", "light", "chat", "voice", "crown", "event", "justice", "neon", "legend"] as const;
export type RankCardId = (typeof RANK_CARD_IDS)[number];

export function isRankCardId(value: unknown): value is RankCardId {
  return typeof value === "string" && (RANK_CARD_IDS as readonly string[]).includes(value);
}

export function isAchievementSeriesKey(value: unknown): value is AchievementSeriesKey {
  return typeof value === "string" && (ACHIEVEMENT_SERIES_KEYS as readonly string[]).includes(value);
}

export type AchievementSeriesSettingDto = { key: AchievementSeriesKey; enabled: boolean };

export type AchievementsSettingsDto = {
  enabled: boolean;
  notifyEnabled: boolean;
  notifyChannelId: string | null;
  series: AchievementSeriesSettingDto[];
};

export const defaultAchievementsSettings: AchievementsSettingsDto = {
  enabled: false,
  notifyEnabled: false,
  notifyChannelId: null,
  series: ACHIEVEMENT_SERIES_KEYS.map(key => ({ key, enabled: true })),
};

export function normalizeAchievementsSettings(value: Partial<AchievementsSettingsDto> | null | undefined): AchievementsSettingsDto {
  const overrides = new Map((value?.series ?? []).map(entry => [entry.key, entry.enabled]));
  return {
    enabled: Boolean(value?.enabled),
    notifyEnabled: Boolean(value?.notifyEnabled),
    notifyChannelId: typeof value?.notifyChannelId === "string" ? value.notifyChannelId : null,
    series: ACHIEVEMENT_SERIES_KEYS.map(key => ({ key, enabled: overrides.get(key) ?? true })),
  };
}

function parseSeries(value: unknown): ParseResult<AchievementSeriesSettingDto[]> {
  if (!Array.isArray(value) || value.length > ACHIEVEMENT_SERIES_KEYS.length) return fieldError("Некорректный список серий достижений.");
  const parsed = new Map<AchievementSeriesKey, boolean>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return fieldError("Некорректная настройка серии достижений.");
    const item = entry as { key?: unknown; enabled?: unknown };
    if (!isAchievementSeriesKey(item.key)) return fieldError("Неизвестная серия достижений.");
    if (parsed.has(item.key)) return fieldError("Серия достижений указана дважды.");
    if (typeof item.enabled !== "boolean") return fieldError("Некорректное состояние серии достижений.");
    parsed.set(item.key, item.enabled);
  }
  return { ok: true, value: ACHIEVEMENT_SERIES_KEYS.map(key => ({ key, enabled: parsed.get(key) ?? true })) };
}

const achievementsSchema = {
  enabled: field.boolean("Некорректное состояние системы достижений."),
  notifyEnabled: field.boolean("Некорректная настройка уведомлений."),
  notifyChannelId: field.snowflakeOrNull("Некорректный канал уведомлений.", true),
  series: field.custom(parseSeries),
};

export function parseAchievementsInput(body: unknown): ParseResult<AchievementsSettingsDto> {
  const parsed = parseSchema(body, achievementsSchema, "Некорректный запрос.");
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if (value.notifyEnabled && !value.notifyChannelId) return fieldError("Выберите канал для уведомлений о достижениях.");
  return { ok: true, value };
}

export type AchievementTierProgressDto = { tier: number; target: number; unlockedAt: number | null };

export type AchievementSeriesProgressDto = {
  key: AchievementSeriesKey;
  progress: number;
  tier: number;
  maxTier: number;
  tiers: AchievementTierProgressDto[];
};

export type GuildAchievementsDto = {
  guildId: string;
  guildName: string;
  series: AchievementSeriesProgressDto[];
};
