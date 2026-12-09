import { isSnowflake, isSnowflakeArray, isSnowflakeOrNull } from "../lib/ids.ts";
import { jsonError, type ParseResult } from "../lib/json.ts";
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

export function parseLevelsInput(body: unknown): ParseResult<LevelsDto> {
  if (!body || typeof body !== "object") return { ok: false, response: jsonError("Некорректный запрос.") };
  const raw = body as Partial<LevelsDto>;
  if (!raw.settings || typeof raw.settings !== "object" || Array.isArray(raw.settings)) return { ok: false, response: jsonError("Некорректные настройки уровней.") };
  const s = raw.settings as Partial<LevelsDto["settings"]>;
  if (typeof s.enabled !== "boolean") return { ok: false, response: jsonError("Некорректное состояние системы уровней.") };
  const numbers = {} as Record<keyof typeof levelRangesDto, number>;
  for (const key of Object.keys(levelRangesDto) as (keyof typeof levelRangesDto)[]) {
    const value = s[key];
    const range = levelRangesDto[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < range.min || value > range.max) {
      return { ok: false, response: jsonError("Некорректные числовые настройки уровней.") };
    }
    numbers[key] = value;
  }
  const notifyMode = notifyModes.find(value => value === s.notifyMode);
  if (!notifyMode) return { ok: false, response: jsonError("Некорректный режим уведомлений.") };
  const notifyChannelId = s.notifyChannelId ?? null;
  if (!isSnowflakeOrNull(notifyChannelId)) return { ok: false, response: jsonError("Некорректный канал уведомлений.") };
  if (s.enabled && notifyMode === "channel" && !notifyChannelId) return { ok: false, response: jsonError("Выберите канал для уведомлений о новом уровне.") };
  const ignoredChannels = s.ignoredChannelIds ?? [];
  const ignoredRoles = s.ignoredRoleIds ?? [];
  if (!isSnowflakeArray(ignoredChannels) || !isSnowflakeArray(ignoredRoles)) return { ok: false, response: jsonError("Некорректные исключения каналов или ролей.") };
  if (ignoredChannels.length > 100 || ignoredRoles.length > 100) return { ok: false, response: jsonError("Слишком много исключений: максимум 100 каналов и 100 ролей.") };
  if (!Array.isArray(raw.rewards) || raw.rewards.length > MAX_REWARDS) return { ok: false, response: jsonError("Некорректный список наград.") };
  const rewards: LevelRewardDto[] = [];
  const levels = new Set<number>();
  for (const entry of raw.rewards) {
    if (!entry || typeof entry !== "object") return { ok: false, response: jsonError("Некорректная награда за уровень.") };
    const reward = entry as Partial<LevelRewardDto>;
    const level = reward.level;
    if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return { ok: false, response: jsonError("Некорректный уровень награды.") };
    if (typeof reward.roleId !== "string" || !isSnowflake(reward.roleId)) return { ok: false, response: jsonError("Некорректная роль награды.") };
    if (levels.has(level)) return { ok: false, response: jsonError("На один уровень можно назначить только одну роль.") };
    levels.add(level);
    rewards.push({ level, roleId: reward.roleId });
  }
  rewards.sort((a, b) => a.level - b.level);

  return {
    ok: true,
    value: {
      settings: {
        enabled: s.enabled,
        xpPerMessage: numbers.xpPerMessage,
        messageCooldownSeconds: numbers.messageCooldownSeconds,
        minMessageLength: numbers.minMessageLength,
        xpPerVoiceMinute: numbers.xpPerVoiceMinute,
        baseXp: numbers.baseXp,
        growthPercent: numbers.growthPercent,
        ignoredChannelIds: [...new Set(ignoredChannels)],
        ignoredRoleIds: [...new Set(ignoredRoles)],
        notifyMode,
        notifyChannelId,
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
