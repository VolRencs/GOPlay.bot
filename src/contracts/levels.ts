import { isSnowflake } from "../lib/ids.ts";
import type { ParseResult } from "../lib/json.ts";
import { field, fieldError, parseSchema } from "./fields.ts";
import { levelDefaults, levelRanges, MAX_LEVEL, MAX_REWARDS, notifyModes, type LevelReward, type LevelSettings, type NotifyMode } from "../lib/levels.ts";

export type LevelSettingsDto = {
  enabled: boolean;
  xpPerMessage: number;
  messageCooldownSeconds: number;
  minMessageLength: number;
  xpPerVoiceMinute: number;
  baseXp: number;
  growthPercent: number;
  ignoredChannelIds: string[];
  ignoredRoleIds: string[];
  notifyMode: NotifyMode;
  notifyChannelId: string | null;
};

export type LevelRewardDto = { level: number; roleId: string };

export type LevelsDto = { settings: LevelSettingsDto; rewards: LevelRewardDto[] };

type LevelsDomain = { settings: LevelSettings; rewards: LevelReward[] };

export const levelRangesDto = {
  xpPerMessage: levelRanges.xp_per_message,
  messageCooldownSeconds: levelRanges.message_cooldown_seconds,
  minMessageLength: levelRanges.min_message_length,
  xpPerVoiceMinute: levelRanges.xp_per_voice_minute,
  baseXp: levelRanges.base_xp,
  growthPercent: levelRanges.growth_percent,
} as const;

export const levelDefaultsDto: LevelSettingsDto = toDto({ settings: levelDefaults, rewards: [] }).settings;

export function toDto(domain: LevelsDomain): LevelsDto {
  return {
    settings: {
      enabled: domain.settings.enabled,
      xpPerMessage: domain.settings.xp_per_message,
      messageCooldownSeconds: domain.settings.message_cooldown_seconds,
      minMessageLength: domain.settings.min_message_length,
      xpPerVoiceMinute: domain.settings.xp_per_voice_minute,
      baseXp: domain.settings.base_xp,
      growthPercent: domain.settings.growth_percent,
      ignoredChannelIds: [...domain.settings.ignored_channel_ids],
      ignoredRoleIds: [...domain.settings.ignored_role_ids],
      notifyMode: domain.settings.notify_mode,
      notifyChannelId: domain.settings.notify_channel_id,
    },
    rewards: domain.rewards.map(reward => ({ level: reward.level, roleId: reward.role_id })).toSorted((a, b) => a.level - b.level),
  };
}

export function normalize(dto: LevelsDto): LevelsDto {
  return toDto(fromDto(dto));
}

const levelNumberField = (key: keyof typeof levelRangesDto) =>
  field.integer(levelRangesDto[key].min, levelRangesDto[key].max, "Некорректные числовые настройки уровней.");

const levelSettingsSchema = {
  enabled: field.boolean("Некорректное состояние системы уровней."),
  xpPerMessage: levelNumberField("xpPerMessage"),
  messageCooldownSeconds: levelNumberField("messageCooldownSeconds"),
  minMessageLength: levelNumberField("minMessageLength"),
  xpPerVoiceMinute: levelNumberField("xpPerVoiceMinute"),
  baseXp: levelNumberField("baseXp"),
  growthPercent: levelNumberField("growthPercent"),
  notifyMode: field.enumOf(notifyModes, "Некорректный режим уведомлений."),
  notifyChannelId: field.snowflakeOrNull("Некорректный канал уведомлений.", true),
  ignoredChannelIds: field.snowflakeList({
    missingAsEmpty: true,
    maxItems: 100,
    arrayError: "Некорректные исключения каналов или ролей.",
    itemError: "Некорректные исключения каналов или ролей.",
    maxError: "Слишком много исключений: максимум 100 каналов и 100 ролей.",
  }),
  ignoredRoleIds: field.snowflakeList({
    missingAsEmpty: true,
    maxItems: 100,
    arrayError: "Некорректные исключения каналов или ролей.",
    itemError: "Некорректные исключения каналов или ролей.",
    maxError: "Слишком много исключений: максимум 100 каналов и 100 ролей.",
  }),
};

function parseRewards(value: unknown): ParseResult<LevelRewardDto[]> {
  if (!Array.isArray(value) || value.length > MAX_REWARDS) return fieldError("Некорректный список наград.");
  const rewards: LevelRewardDto[] = [];
  const levels = new Set<number>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return fieldError("Некорректная награда за уровень.");
    const reward = entry as Partial<LevelRewardDto>;
    const level = reward.level;
    if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return fieldError("Некорректный уровень награды.");
    if (typeof reward.roleId !== "string" || !isSnowflake(reward.roleId)) return fieldError("Некорректная роль награды.");
    if (levels.has(level)) return fieldError("На один уровень можно назначить только одну роль.");
    levels.add(level);
    rewards.push({ level, roleId: reward.roleId });
  }
  return { ok: true, value: rewards.sort((a, b) => a.level - b.level) };
}

const levelsSchema = {
  settings: field.object(levelSettingsSchema, "Некорректные настройки уровней."),
  rewards: field.custom(parseRewards),
};

export function parseLevelsInput(body: unknown): ParseResult<LevelsDto> {
  const parsed = parseSchema(body, levelsSchema, "Некорректный запрос.");
  if (!parsed.ok) return parsed;
  const { settings, rewards } = parsed.value;
  if (settings.enabled && settings.notifyMode === "channel" && !settings.notifyChannelId) {
    return fieldError("Выберите канал для уведомлений о новом уровне.");
  }
  return {
    ok: true,
    value: {
      settings: {
        enabled: settings.enabled,
        xpPerMessage: settings.xpPerMessage,
        messageCooldownSeconds: settings.messageCooldownSeconds,
        minMessageLength: settings.minMessageLength,
        xpPerVoiceMinute: settings.xpPerVoiceMinute,
        baseXp: settings.baseXp,
        growthPercent: settings.growthPercent,
        ignoredChannelIds: settings.ignoredChannelIds,
        ignoredRoleIds: settings.ignoredRoleIds,
        notifyMode: settings.notifyMode,
        notifyChannelId: settings.notifyChannelId,
      },
      rewards,
    },
  };
}

export function fromDto(dto: LevelsDto): LevelsDomain {
  return {
    settings: {
      enabled: dto.settings.enabled,
      xp_per_message: dto.settings.xpPerMessage,
      message_cooldown_seconds: dto.settings.messageCooldownSeconds,
      min_message_length: dto.settings.minMessageLength,
      xp_per_voice_minute: dto.settings.xpPerVoiceMinute,
      base_xp: dto.settings.baseXp,
      growth_percent: dto.settings.growthPercent,
      ignored_channel_ids: [...dto.settings.ignoredChannelIds],
      ignored_role_ids: [...dto.settings.ignoredRoleIds],
      notify_mode: dto.settings.notifyMode,
      notify_channel_id: dto.settings.notifyChannelId,
    },
    rewards: dto.rewards.map(reward => ({ level: reward.level, role_id: reward.roleId })).toSorted((a, b) => a.level - b.level),
  };
}
