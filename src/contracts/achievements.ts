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

export type AchievementsSettingsDto = {
  enabled: boolean;
  notifyEnabled: boolean;
  notifyChannelId: string | null;
};

export const defaultAchievementsSettings: AchievementsSettingsDto = {
  enabled: false,
  notifyEnabled: false,
  notifyChannelId: null,
};

export function normalizeAchievementsSettings(value: Partial<AchievementsSettingsDto> | null | undefined): AchievementsSettingsDto {
  return {
    enabled: Boolean(value?.enabled),
    notifyEnabled: Boolean(value?.notifyEnabled),
    notifyChannelId: typeof value?.notifyChannelId === "string" ? value.notifyChannelId : null,
  };
}

const achievementsSchema = {
  enabled: field.boolean("Некорректное состояние системы достижений."),
  notifyEnabled: field.boolean("Некорректная настройка уведомлений."),
  notifyChannelId: field.snowflakeOrNull("Некорректный канал уведомлений.", true),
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
