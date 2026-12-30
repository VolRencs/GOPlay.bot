import type { Bi } from "../../contracts/locales.ts";
import { ACHIEVEMENT_SERIES_KEYS, type AchievementSeriesKey, type RankCardId } from "../../contracts/achievements.ts";

export type AchievementMetric = "messages" | "voice_seconds" | "level" | "events_joined" | "appeals_approved" | "music_tracks";
export type AchievementUnit = "count" | "seconds" | "level";

export type AchievementTierDefinition = {
  tier: number;
  target: number;
  title: Bi;
  emoji: string;
};

export type AchievementSeriesDefinition = {
  key: AchievementSeriesKey;
  metric: AchievementMetric;
  unit: AchievementUnit;
  title: Bi;
  description: Bi;
  emoji: string;
  cardId: RankCardId;
  tiers: readonly AchievementTierDefinition[];
};

const SERIES: readonly AchievementSeriesDefinition[] = [
  {
    key: "messages",
    metric: "messages",
    unit: "count",
    title: { ru: "Активность в чате", en: "Chat activity" },
    description: { ru: "Количество отправленных сообщений на сервере.", en: "Messages sent on the server." },
    emoji: "💬",
    cardId: "chat",
    tiers: [
      { tier: 1, target: 10, title: { ru: "Первые слова", en: "First words" }, emoji: "💬" },
      { tier: 2, target: 100, title: { ru: "Болтун", en: "Chatterbox" }, emoji: "🗨️" },
      { tier: 3, target: 1_000, title: { ru: "Душа компании", en: "Life of the party" }, emoji: "💬" },
      { tier: 4, target: 10_000, title: { ru: "Легенда чата", en: "Chat legend" }, emoji: "👑" },
    ],
  },
  {
    key: "voice",
    metric: "voice_seconds",
    unit: "seconds",
    title: { ru: "Голосовая активность", en: "Voice activity" },
    description: { ru: "Время, проведённое в голосовых каналах.", en: "Time spent in voice channels." },
    emoji: "🎙️",
    cardId: "voice",
    tiers: [
      { tier: 1, target: 3_600, title: { ru: "На связи", en: "On the line" }, emoji: "🎙️" },
      { tier: 2, target: 36_000, title: { ru: "Голосовой ветеран", en: "Voice veteran" }, emoji: "🎧" },
      { tier: 3, target: 180_000, title: { ru: "Хранитель войса", en: "Voice keeper" }, emoji: "🔊" },
      { tier: 4, target: 360_000, title: { ru: "Голос сервера", en: "Voice of the server" }, emoji: "🏆" },
    ],
  },
  {
    key: "levels",
    metric: "level",
    unit: "level",
    title: { ru: "Опыт и уровни", en: "XP and levels" },
    description: { ru: "Достигнутый уровень в системе опыта сервера.", en: "Reached level in the server XP system." },
    emoji: "⭐",
    cardId: "crown",
    tiers: [
      { tier: 1, target: 5, title: { ru: "Новичок", en: "Newcomer" }, emoji: "⭐" },
      { tier: 2, target: 10, title: { ru: "Опытный", en: "Experienced" }, emoji: "🌟" },
      { tier: 3, target: 25, title: { ru: "Ветеран", en: "Veteran" }, emoji: "🏅" },
      { tier: 4, target: 50, title: { ru: "Мастер", en: "Master" }, emoji: "👑" },
    ],
  },
  {
    key: "events",
    metric: "events_joined",
    unit: "count",
    title: { ru: "Участник событий", en: "Event participant" },
    description: { ru: "Количество событий, в которых вы участвовали.", en: "Events you joined." },
    emoji: "🎉",
    cardId: "event",
    tiers: [
      { tier: 1, target: 1, title: { ru: "Первый ивент", en: "First event" }, emoji: "🎉" },
      { tier: 2, target: 5, title: { ru: "Завсегдатай", en: "Regular" }, emoji: "🎪" },
      { tier: 3, target: 15, title: { ru: "Душа событий", en: "Event soul" }, emoji: "🎊" },
    ],
  },
  {
    key: "appeals",
    metric: "appeals_approved",
    unit: "count",
    title: { ru: "Справедливость", en: "Justice" },
    description: { ru: "Одобренные апелляции на ваши наказания.", en: "Approved appeals for your punishments." },
    emoji: "⚖️",
    cardId: "justice",
    tiers: [
      { tier: 1, target: 1, title: { ru: "Второй шанс", en: "Second chance" }, emoji: "⚖️" },
      { tier: 2, target: 3, title: { ru: "Настойчивость", en: "Persistence" }, emoji: "📜" },
      { tier: 3, target: 5, title: { ru: "Праведник", en: "Righteous" }, emoji: "🏛️" },
    ],
  },
  {
    key: "music",
    metric: "music_tracks",
    unit: "count",
    title: { ru: "Музыка", en: "Music" },
    description: { ru: "Треки, которые вы включали через музыкального бота.", en: "Tracks you played through the music bot." },
    emoji: "🎵",
    cardId: "neon",
    tiers: [
      { tier: 1, target: 1, title: { ru: "Первый трек", en: "First track" }, emoji: "🎵" },
      { tier: 2, target: 10, title: { ru: "Меломан", en: "Music lover" }, emoji: "🎶" },
      { tier: 3, target: 50, title: { ru: "DJ", en: "DJ" }, emoji: "🎧" },
      { tier: 4, target: 100, title: { ru: "Музыкальная легенда", en: "Music legend" }, emoji: "🎼" },
    ],
  },
];

export const ACHIEVEMENT_SERIES = SERIES;
export const ACHIEVEMENT_SERIES_MAP = Object.fromEntries(SERIES.map(series => [series.key, series])) as Record<AchievementSeriesKey, AchievementSeriesDefinition>;

export function achievementSeries(key: AchievementSeriesKey): AchievementSeriesDefinition {
  return ACHIEVEMENT_SERIES_MAP[key];
}

export function maxTierOf(series: AchievementSeriesDefinition): number {
  return series.tiers.at(-1)?.tier ?? 0;
}

export function seriesByMetric(metric: AchievementMetric): AchievementSeriesDefinition | undefined {
  return ACHIEVEMENT_SERIES.find(series => series.metric === metric);
}

export function achievementTier(series: AchievementSeriesDefinition, tier: number): AchievementTierDefinition | undefined {
  return series.tiers.find(entry => entry.tier === tier);
}

export function allSeriesKeysInOrder(): readonly AchievementSeriesKey[] {
  return ACHIEVEMENT_SERIES_KEYS;
}
