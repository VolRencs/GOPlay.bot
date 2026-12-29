import { langQueries, stmt } from "../db/statements.ts";
import { createGuildSettingsCache } from "./settings-cache.ts";
import { parseStringArray, safeJson, stableJson } from "./json.ts";
import { clampNumber, clampMusicSeconds, DEFAULT_MUSIC_LEAVE_SECONDS } from "./constants.ts";
import { levelDefaults, levelRanges, notifyModes, type LevelReward, type LevelSettings, type NotifyMode } from "./levels.ts";
import { toDto as toLevelsDto, type LevelsDto } from "../contracts/levels.ts";
import { toDto, welcomeDefaults, type WelcomeDto } from "../contracts/welcome.ts";
import { LOG_DEFS, LOG_TYPES } from "./logging/registry.ts";
import { fromDto as fromLoggingDto, type LoggingDto } from "../contracts/logging.ts";
import { channelRef, formatLeaveAfter, roleRef } from "./format.ts";
import { toDto as toMusicDto, type MusicDomain, type MusicDto } from "../contracts/music.ts";
import { toDto as toTempPresetDto, type TempPutBody } from "../contracts/tempchannels.ts";
import { toAutoroleDto, type AutoroleDto } from "../contracts/roles.ts";
import type { LevelSettingsRow, MusicSettingsRow } from "../db/rows.ts";

export function autoroleState(guildId: string): { state: AutoroleDto; exists: boolean } {
  const row = stmt.autoroleSettings.get(guildId);
  return { state: toAutoroleDto({ enabled: row?.enabled ?? 0, role_id: row?.role_id ?? null }), exists: Boolean(row) };
}

function loadAutorole(guildId: string): AutoroleDto {
  return autoroleState(guildId).state;
}

const autoroleCache = createGuildSettingsCache<AutoroleDto>(loadAutorole);

export const autoroleSettingsFor = autoroleCache.get;
export const invalidateAutoroleSettings = autoroleCache.delete;

function musicSettingsFromRow(row: MusicSettingsRow | undefined): MusicDomain {
  return {
    command_channel_id: row?.command_channel_id ?? null,
    voice_channel_ids: parseStringArray(row?.voice_channel_ids_json),
    allowed_role_ids: parseStringArray(row?.allowed_role_ids_json),
    leave_after_seconds: clampMusicSeconds(row?.leave_after_seconds ?? DEFAULT_MUSIC_LEAVE_SECONDS),
    playlists_enabled: row?.playlists_enabled !== 0,
    playlist_role_ids: parseStringArray(row?.playlist_role_ids_json),
  };
}

function loadMusicSettings(guildId: string): MusicDomain {
  return musicSettingsFromRow(stmt.musicSettings.get(guildId));
}

const musicCache = createGuildSettingsCache<MusicDomain>(loadMusicSettings);

export const musicSettingsFor = musicCache.get;
export const invalidateMusicSettings = musicCache.delete;

const clampInt = (value: unknown, fallback: number, range: { min: number; max: number }): number => clampNumber(value, fallback, range.min, range.max, "integer");

function levelSettingsFromRow(row: LevelSettingsRow | undefined): LevelSettings {
  if (!row) return { ...levelDefaults, ignored_channel_ids: [], ignored_role_ids: [] };
  return {
    enabled: Boolean(row.enabled),
    xp_per_message: clampInt(row.xp_per_message, levelDefaults.xp_per_message, levelRanges.xp_per_message),
    message_cooldown_seconds: clampInt(row.message_cooldown_seconds, levelDefaults.message_cooldown_seconds, levelRanges.message_cooldown_seconds),
    min_message_length: clampInt(row.min_message_length, levelDefaults.min_message_length, levelRanges.min_message_length),
    xp_per_voice_minute: clampInt(row.xp_per_voice_minute, levelDefaults.xp_per_voice_minute, levelRanges.xp_per_voice_minute),
    base_xp: clampInt(row.base_xp, levelDefaults.base_xp, levelRanges.base_xp),
    growth_percent: clampInt(row.growth_percent, levelDefaults.growth_percent, levelRanges.growth_percent),
    ignored_channel_ids: parseStringArray(row.ignored_channel_ids_json),
    ignored_role_ids: parseStringArray(row.ignored_role_ids_json),
    notify_mode: notifyModes.find(value => value === row.notify_mode) ?? levelDefaults.notify_mode,
    notify_channel_id: typeof row.notify_channel_id === "string" ? row.notify_channel_id : null,
  };
}

const levelsCache = createGuildSettingsCache<LevelSettings>(guildId => levelSettingsFromRow(stmt.levelSettings.get(guildId)));

export const levelSettingsFor = levelsCache.get;
export const invalidateLevelSettings = levelsCache.delete;

export function levelRewardsFor(guildId: string): LevelReward[] {
  return stmt.levelRewardsAll.all(guildId);
}

export const autoroleView = (state: AutoroleDto) => ({
  "Включено": state.enabled,
  "Роль": state.roleId ? roleRef(state.roleId) : null,
});

function loaded<Row, State>(load: (guildId: string) => Row | undefined, map: (row: Row) => State, fallback: () => State) {
  return (guildId: string) => {
    const row = load(guildId);
    return { state: row !== undefined ? map(row) : fallback(), exists: row !== undefined };
  };
}

export const langState = loaded(guildId => langQueries.get.get(guildId), row => row.lang, () => "ru");

export const langView = (lang: string) => ({
  "Язык": lang === "en" ? "английский" : lang === "ru" ? "русский" : lang,
});

export const loggingState = loaded(
  guildId => stmt.loggingSettings.get(guildId),
  row => fromLoggingDto({ channelId: row.channel_id, categories: safeJson<Record<string, boolean>>(row.categories_json, {}) }),
  () => fromLoggingDto({}),
);

export const loggingView = (state: LoggingDto) => ({
  "Канал": state.channelId ? channelRef(state.channelId) : null,
  "Включено": LOG_TYPES.filter(type => state.categories[type]).map(type => LOG_DEFS[type].title.ru),
});

export const musicState = loaded(guildId => stmt.musicSettings.get(guildId), row => toMusicDto(musicSettingsFromRow(row)), () => toMusicDto(musicSettingsFromRow(undefined)));

export const musicView = (state: MusicDto) => ({
  "Канал команд": state.commandChannelId ? channelRef(state.commandChannelId) : null,
  "Голосовые каналы": state.voiceChannelIds.map(channelRef),
  "Разрешённые роли": state.allowedRoleIds.map(roleRef),
  "Плейлисты": state.playlistsEnabled,
  "Роли плейлистов": state.playlistRoleIds.map(roleRef),
  "Автовыход": formatLeaveAfter(state.leaveAfterSeconds),
});

const notifyModeLabels: Record<NotifyMode, string> = { off: "выключены", dm: "в личные сообщения", channel: "в канал" };

export function levelsState(guildId: string): { state: LevelsDto; exists: boolean } {
  const row = stmt.levelSettings.get(guildId);
  return {
    state: toLevelsDto({ settings: levelSettingsFromRow(row), rewards: levelRewardsFor(guildId) }),
    exists: Boolean(row),
  };
}

export const levelsView = (state: LevelsDto) => ({
  "Система уровней": state.settings.enabled,
  "XP за сообщение": state.settings.xpPerMessage,
  "Кулдаун сообщений, с": state.settings.messageCooldownSeconds,
  "Мин. длина сообщения": state.settings.minMessageLength,
  "XP за минуту голоса": state.settings.xpPerVoiceMinute,
  "Базовый XP": state.settings.baseXp,
  "Рост, %": state.settings.growthPercent,
  "Исключённые каналы": state.settings.ignoredChannelIds.map(channelRef),
  "Исключённые роли": state.settings.ignoredRoleIds.map(roleRef),
  "Уведомления": notifyModeLabels[state.settings.notifyMode],
  "Канал уведомлений": state.settings.notifyChannelId ? channelRef(state.settings.notifyChannelId) : null,
  "Награды": state.rewards.map(reward => `ур. ${reward.level} → ${roleRef(reward.roleId)}`),
});

export function tempchannelsState(guildId: string): { state: TempPutBody; exists: boolean } {
  const rows = stmt.tempPresets.all(guildId);
  return { state: { presets: rows.map(toTempPresetDto) }, exists: rows.length > 0 };
}

export const tempchannelsView = (state: TempPutBody) => ({
  "Шаблоны": state.presets.map(preset => {
    const config = preset.config;
    const permissions = [
      config.canRename ? "переименование" : "",
      config.canManageAccess ? "доступ" : "",
      config.canClose ? "закрытие" : "",
    ].filter(Boolean).join(", ") || "нет";
    return `${preset.name}: каналы [${[...preset.triggerChannelIds].sort().join(", ")}] · категория ${config.categoryId ? channelRef(config.categoryId) : "—"} · шаблон «${config.nameTemplate}» · лимит ${config.userLimit} · права: ${permissions}`;
  }),
});

export const welcomeState = loaded(guildId => stmt.welcomeSettings.get(guildId), toDto, () => ({ ...welcomeDefaults }));

export const welcomeView = (state: WelcomeDto) => ({
  "Режим приветствия": state.enabled,
  "Канал приветствия": state.channelId ? channelRef(state.channelId) : null,
  "Текст приветствия": state.message,
  "Персональная картинка": state.imageEnabled,
  "Настройки картинки": stableJson(state.imageConfig),
  "Режим прощания": state.goodbyeEnabled,
  "Канал прощания": state.goodbyeChannelId ? channelRef(state.goodbyeChannelId) : null,
  "Текст прощания": state.goodbyeMessage,
});
