import { langQueries, loggingQueries, musicQueries, stmt, tempchannelQueries, welcomeQueries } from "../db/statements.ts";
import { createGuildSettingsCache } from "../lib/settings-cache.ts";
import { ApiError, parseStringArray, safeJson, stableJson } from "../lib/json.ts";
import { clampNumber, clampMusicSeconds, DEFAULT_MUSIC_LEAVE_SECONDS } from "../lib/constants.ts";
import { levelDefaults, levelRanges, notifyModes, type LevelReward, type LevelSettings, type NotifyMode } from "../lib/levels.ts";
import { toDto as toLevelsDto, fromDto as fromLevelsDto, parseLevelsInput, type LevelsDto } from "../contracts/levels.ts";
import { toDto, fromDto as fromWelcomeDto, parseWelcomeInput, welcomeDefaults, type WelcomeDto } from "../contracts/welcome.ts";
import { LOG_DEFS, LOG_TYPES } from "../contracts/logging.ts";
import { fromDto as fromLoggingDto, parseLoggingInput, type LoggingDto } from "../contracts/logging.ts";
import { channelRef, formatLeaveAfter, roleRef } from "../lib/format.ts";
import { toDto as toMusicDto, fromDto as fromMusicDto, parseMusicInput, type MusicDomain, type MusicDto } from "../contracts/music.ts";
import { toDto as toTempPresetDto, parseTempchannelsInput, type TempPutBody } from "../contracts/tempchannels.ts";
import { toAutoroleDto, fromAutoroleDto, parseAutoroleInput, type AutoroleDto } from "../contracts/roles.ts";
import type { LevelSettingsRow, MusicSettingsRow } from "../db/statements.ts";
import { parseLangInput } from "../contracts/dashboard.ts";
import { ACHIEVEMENT_SERIES_KEYS, defaultAchievementsSettings, normalizeAchievementsSettings, parseAchievementsInput, type AchievementsSettingsDto } from "../contracts/achievements.ts";
import { achievementOverrideRows, getAchievementSettingsRow, replaceAchievementOverrides, saveAchievementSettingsRow } from "../db/achievements.ts";
import { achievementSeries } from "../lib/achievements/catalog.ts";
import { AUDIT_SECTION } from "../lib/labels.ts";
import { CHANNEL_TYPES, ensureResources } from "../lib/guild-resources.ts";
import type { SettingsSection } from "../lib/settings-route.ts";

export function autoroleState(guildId: string): { state: AutoroleDto; exists: boolean } {
  const row = stmt.autoroleSettings.get(guildId);
  return { state: toAutoroleDto({ enabled: row?.enabled ?? 0, role_id: row?.role_id ?? null }), exists: Boolean(row) };
}

function loadAutorole(guildId: string): AutoroleDto {
  return autoroleState(guildId).state;
}

const autoroleCache = createGuildSettingsCache<AutoroleDto>(loadAutorole);

export const autoroleSettingsFor = autoroleCache.get;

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

const clampInt = (value: unknown, fallback: number, range: { min: number; max: number }): number => clampNumber(value, fallback, range.min, range.max, "integer");

function levelSettingsFromRow(row: LevelSettingsRow | undefined): LevelSettings {
  if (!row) return { ...levelDefaults };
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

const langView = (lang: string) => ({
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

function loadAchievementsSettings(guildId: string): AchievementsSettingsDto {
  const row = getAchievementSettingsRow(guildId);
  if (!row) return normalizeAchievementsSettings(defaultAchievementsSettings);
  const overrides = new Map(achievementOverrideRows(guildId).map(entry => [entry.series_key, Boolean(entry.enabled)]));
  return normalizeAchievementsSettings({
    enabled: Boolean(row.enabled),
    notifyEnabled: Boolean(row.notify_enabled),
    notifyChannelId: row.notify_channel_id,
    series: ACHIEVEMENT_SERIES_KEYS.map(key => ({ key, enabled: overrides.get(key) ?? true })),
  });
}

const achievementsCache = createGuildSettingsCache<AchievementsSettingsDto>(loadAchievementsSettings);

export const achievementsSettingsFor = achievementsCache.get;

export function achievementsState(guildId: string): { state: AchievementsSettingsDto; exists: boolean } {
  return { state: loadAchievementsSettings(guildId), exists: Boolean(getAchievementSettingsRow(guildId)) };
}

export const achievementsView = (state: AchievementsSettingsDto) => ({
  "Система достижений": state.enabled ? "включена" : "выключена",
  "Уведомления": state.notifyEnabled ? "включены" : "выключены",
  "Канал уведомлений": state.notifyChannelId ? channelRef(state.notifyChannelId) : null,
  "Активные серии": state.series.filter(entry => entry.enabled).map(entry => achievementSeries(entry.key).title.ru),
});

const achievementsSection: SettingsSection<AchievementsSettingsDto> = {
  key: "achievements",
  load: achievementsState,
  parse: parseAchievementsInput,
  validate: async (guildId, value) => {
    if (value.notifyEnabled) await ensureResources(guildId, { channels: { ids: [value.notifyChannelId], types: CHANNEL_TYPES.text } });
  },
  view: achievementsView,
  save: (guildId, state) => {
    saveAchievementSettingsRow(guildId, state.enabled, state.notifyEnabled, state.notifyChannelId);
    replaceAchievementOverrides(guildId, state.series.map(entry => ({ series_key: entry.key, enabled: entry.enabled })));
  },
  section: AUDIT_SECTION.achievements,
  prefix: "Достижения: ",
  saveMissing: true,
};

const autoroleSection: SettingsSection<AutoroleDto> = {
  key: "autorole",
  load: autoroleState,
  parse: parseAutoroleInput,
  validate: async (guildId, value) => {
    if (!value.enabled) return;
    if (!value.roleId) throw new ApiError(400, "Выберите роль для автороли.");
    await ensureResources(guildId, { roles: { ids: [value.roleId], assignable: true } });
  },
  view: autoroleView,
  save: (guildId, state) => {
    const row = fromAutoroleDto(state);
    stmt.autoroleUpsert.run({ guild_id: guildId, enabled: row.enabled, role_id: row.role_id });
  },
  section: AUDIT_SECTION.roles,
  prefix: "Автороль при входе: ",
};

const langSection: SettingsSection<string> = {
  key: "lang",
  load: langState,
  get: guildId => ({ lang: langState(guildId).state }),
  parse: parseLangInput,
  view: langView,
  save: (guildId, lang) => {
    langQueries.update.run(lang, guildId, lang);
  },
  section: AUDIT_SECTION.settings,
  prefix: "Язык сообщений бота: ",
};

const levelsSection: SettingsSection<LevelsDto> = {
  key: "levels",
  load: levelsState,
  parse: parseLevelsInput,
  validate: async (guildId, value) => {
    await ensureResources(
      guildId,
      ...(value.settings.notifyMode === "channel" ? [{ channels: { ids: [value.settings.notifyChannelId], types: CHANNEL_TYPES.text } }] : []),
      { channels: { ids: value.settings.ignoredChannelIds, types: [...CHANNEL_TYPES.text, ...CHANNEL_TYPES.voice] } },
      { roles: { ids: value.settings.ignoredRoleIds } },
      { roles: { ids: value.rewards.map(reward => reward.roleId), assignable: true } },
    );
  },
  view: levelsView,
  save: (guildId, state) => {
    const domain = fromLevelsDto(state);
    stmt.levelSettingsUpsert.run({
      guild_id: guildId,
      enabled: +domain.settings.enabled,
      xp_per_message: domain.settings.xp_per_message,
      message_cooldown_seconds: domain.settings.message_cooldown_seconds,
      min_message_length: domain.settings.min_message_length,
      xp_per_voice_minute: domain.settings.xp_per_voice_minute,
      base_xp: domain.settings.base_xp,
      growth_percent: domain.settings.growth_percent,
      ignored_channel_ids_json: JSON.stringify(domain.settings.ignored_channel_ids),
      ignored_role_ids_json: JSON.stringify(domain.settings.ignored_role_ids),
      notify_mode: domain.settings.notify_mode,
      notify_channel_id: domain.settings.notify_channel_id,
    });
    stmt.levelRewardsDelete.run(guildId);
    for (const reward of domain.rewards) stmt.levelRewardsInsert.run(guildId, reward.level, reward.role_id);
  },
  section: AUDIT_SECTION.levels,
  sortArrays: true,
  prefix: "Система уровней: ",
};

const loggingSection: SettingsSection<LoggingDto> = {
  key: "logging",
  load: loggingState,
  parse: parseLoggingInput,
  validate: async (guildId, value) => {
    await ensureResources(guildId, { channels: { ids: [value.channelId], types: CHANNEL_TYPES.text } });
  },
  view: loggingView,
  save: (guildId, state) => {
    loggingQueries.upsert.run({ guild_id: guildId, channel_id: state.channelId, categories_json: JSON.stringify(state.categories) });
  },
  section: AUDIT_SECTION.logging,
  prefix: "Журнал событий: ",
  saveMissing: true,
};

const musicSection: SettingsSection<MusicDto> = {
  key: "music",
  load: musicState,
  parse: (body, _guildId, current) => parseMusicInput(body, current),
  validate: async (guildId, value) => {
    await ensureResources(
      guildId,
      { channels: { ids: [value.commandChannelId], types: CHANNEL_TYPES.text } },
      { channels: { ids: value.voiceChannelIds, types: CHANNEL_TYPES.voice } },
      { roles: { ids: [...value.allowedRoleIds, ...(value.playlistsEnabled ? value.playlistRoleIds : [])] } },
    );
  },
  view: musicView,
  save: (guildId, state) => {
    const row = fromMusicDto(state);
    musicQueries.upsert.run({
      guild_id: guildId,
      command_channel_id: row.command_channel_id,
      voice_channel_ids_json: JSON.stringify(row.voice_channel_ids),
      allowed_role_ids_json: JSON.stringify(row.allowed_role_ids),
      leave_after_seconds: row.leave_after_seconds,
      playlists_enabled: +row.playlists_enabled,
      playlist_role_ids_json: JSON.stringify(row.playlist_role_ids),
    });
  },
  section: AUDIT_SECTION.music,
  sortArrays: true,
  prefix: "Настройки музыки: ",
  saveMissing: true,
};

const tempchannelsSection: SettingsSection<TempPutBody> = {
  key: "tempchannels",
  load: tempchannelsState,
  parse: parseTempchannelsInput,
  validate: async (guildId, value) => {
    await ensureResources(
      guildId,
      { channels: { ids: value.presets.map(preset => preset.config.categoryId), types: CHANNEL_TYPES.category } },
      { channels: { ids: value.presets.flatMap(preset => preset.triggerChannelIds), types: CHANNEL_TYPES.voice } },
    );
  },
  view: tempchannelsView,
  save: (guildId, value) => {
    tempchannelQueries.delete.run(guildId);
    for (const preset of value.presets) {
      tempchannelQueries.insert.run(guildId, preset.name, JSON.stringify(preset.triggerChannelIds), preset.config.categoryId, preset.config.nameTemplate, preset.config.userLimit, preset.config.canRename ? 1 : 0, preset.config.canManageAccess ? 1 : 0, preset.config.canClose ? 1 : 0);
    }
  },
  respond: guildId => tempchannelsState(guildId).state,
  section: AUDIT_SECTION.tempchannels,
  prefix: "Шаблоны: ",
};

export const welcomeSection: SettingsSection<WelcomeDto> = {
  key: "welcome",
  load: welcomeState,
  parse: parseWelcomeInput,
  validate: async (guildId, value) => {
    await ensureResources(guildId, { channels: { ids: [value.enabled ? value.channelId : null, value.goodbyeEnabled ? value.goodbyeChannelId : null], types: CHANNEL_TYPES.text } });
  },
  view: welcomeView,
  save: (guildId, state) => {
    const row = fromWelcomeDto(state);
    welcomeQueries.upsert.run({
      guild_id: guildId,
      enabled: row.enabled,
      channel_id: row.channel_id,
      message: row.message,
      image_enabled: row.image_enabled,
      image_config_json: row.image_config_json,
      goodbye_enabled: row.goodbye_enabled,
      goodbye_channel_id: row.goodbye_channel_id,
      goodbye_message: row.goodbye_message,
    });
  },
  section: AUDIT_SECTION.welcome,
  prefix: "Приветствие: ",
  opaque: { "Настройки картинки": "изменены" },
  saveMissing: true,
};

export const SETTINGS_SECTIONS = {
  achievements: achievementsSection,
  autorole: autoroleSection,
  lang: langSection,
  levels: levelsSection,
  logging: loggingSection,
  music: musicSection,
  tempchannels: tempchannelsSection,
  welcome: welcomeSection,
} as const;
