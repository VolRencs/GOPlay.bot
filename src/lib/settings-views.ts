import { stmt } from "../db/statements.ts";
import { langQueries } from "../db/statements.ts";
import { levelRewardsFor, levelSettingsFromRow } from "./levels-store.ts";
import type { NotifyMode } from "./levels.ts";
import { toDto as toLevelsDto, type LevelsDto } from "../contracts/levels.ts";
import { toDto, welcomeDefaults, type WelcomeDto } from "../contracts/welcome.ts";
import { LOG_DEFS, LOG_TYPES } from "./logging/registry.ts";
import { fromDto as fromLoggingDto, type LoggingDto } from "../contracts/logging.ts";
import { safeJson, stableJson } from "./json.ts";
import { channelRef, formatLeaveAfter, roleRef } from "./format.ts";
import { toDto as toMusicDto, type MusicDto } from "../contracts/music.ts";
import { toDto as toTempPresetDto, type TempPutBody } from "../contracts/tempchannels.ts";
import { musicSettingsFromRow } from "./music-settings.ts";
import type { AutoroleDto } from "../contracts/roles.ts";
export { autoroleState } from "./autorole.ts";

export const autoroleView = (state: AutoroleDto) => ({
  "Включено": state.enabled,
  "Роль": state.roleId ? roleRef(state.roleId) : null,
});

function loaded<Row, State>(load: (guildId: string) => Row | undefined, map: (row: Row) => State, fallback: () => State) {
  return (guildId: string) => {
    const row = load(guildId);
    const exists = Array.isArray(row) ? row.length > 0 : row !== undefined;
    return { state: row ? map(row) : fallback(), exists };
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

export const tempchannelsState = loaded(
  guildId => stmt.tempPresets.all(guildId),
  rows => ({ presets: rows.map(toTempPresetDto) }),
  () => ({ presets: [] }),
);

export const tempchannelsView = (state: TempPutBody) => ({
  "Шаблоны": state.presets.map(preset => {
    const config = preset.config;
    const permissions = [
      config.canRename ? "переименование" : "",
      config.canManageAccess ? "доступ" : "",
      config.canClose ? "закрытие" : "",
    ].filter(Boolean).join(", ") || "нет";
    return `${preset.name}: каналы [${[...preset.triggerChannelIds].sort().join(", ")}] · категория ${config.categoryId ?? "—"} · шаблон «${config.nameTemplate}» · лимит ${config.userLimit} · права: ${permissions}`;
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
