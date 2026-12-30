import type { Bi } from "../../contracts/locales.ts";
import { RANK_CARD_IDS, type AchievementSeriesKey, type RankCardId } from "../../contracts/achievements.ts";

export type RankCardPattern = "minimal" | "grid" | "waves" | "bars" | "crown" | "confetti" | "seal" | "vinyl" | "legend";

export type RankCardPalette = {
  bgTop: string;
  bgBottom: string;
  accent: string;
  accent2: string;
  text: string;
  muted: string;
  panel: string;
  track: string;
};

export type RankCardDesign = {
  id: RankCardId;
  title: Bi;
  description: Bi;
  requiredSeries: AchievementSeriesKey | null;
  requiresAllSeries: boolean;
  requirement: Bi;
  pattern: RankCardPattern;
  palette: RankCardPalette;
};

const BASE_REQUIREMENT: Bi = { ru: "Доступно всем", en: "Available to everyone" };

export const RANK_CARD_DESIGNS: readonly RankCardDesign[] = [
  {
    id: "classic",
    title: { ru: "Классика", en: "Classic" },
    description: { ru: "Тёмный графит с фиолетово-синим градиентом.", en: "Dark graphite with a violet-blue gradient." },
    requiredSeries: null,
    requiresAllSeries: false,
    requirement: BASE_REQUIREMENT,
    pattern: "minimal",
    palette: { bgTop: "#141625", bgBottom: "#1d2247", accent: "#8b5cf6", accent2: "#38bdf8", text: "#f8fafc", muted: "#94a3b8", panel: "#1e2438", track: "#2c3350" },
  },
  {
    id: "light",
    title: { ru: "Светлая", en: "Light" },
    description: { ru: "Светлый минимализм с мягкими линиями.", en: "Bright minimalism with soft lines." },
    requiredSeries: null,
    requiresAllSeries: false,
    requirement: BASE_REQUIREMENT,
    pattern: "minimal",
    palette: { bgTop: "#f8fafc", bgBottom: "#e2e8f0", accent: "#6366f1", accent2: "#0ea5e9", text: "#0f172a", muted: "#475569", panel: "#ffffff", track: "#cbd5e1" },
  },
  {
    id: "chat",
    title: { ru: "Поток", en: "Stream" },
    description: { ru: "Сине-голубые волны и пузыри сообщений.", en: "Blue waves and chat bubbles." },
    requiredSeries: "messages",
    requiresAllSeries: false,
    requirement: { ru: "Максимальный уровень серии «Активность в чате»", en: "Max level of the Chat activity series" },
    pattern: "waves",
    palette: { bgTop: "#071b33", bgBottom: "#0b3b63", accent: "#38bdf8", accent2: "#60a5fa", text: "#f0f9ff", muted: "#93c5fd", panel: "#0d2a4a", track: "#16466f" },
  },
  {
    id: "voice",
    title: { ru: "Волна", en: "Wave" },
    description: { ru: "Тёмная бирюза с эквалайзером и звуковой волной.", en: "Deep teal with an equalizer and sound wave." },
    requiredSeries: "voice",
    requiresAllSeries: false,
    requirement: { ru: "Максимальный уровень серии «Голосовая активность»", en: "Max level of the Voice activity series" },
    pattern: "bars",
    palette: { bgTop: "#041f24", bgBottom: "#0a3d44", accent: "#2dd4bf", accent2: "#22d3ee", text: "#ecfeff", muted: "#99f6e4", panel: "#0a3038", track: "#115e63" },
  },
  {
    id: "crown",
    title: { ru: "Корона", en: "Crown" },
    description: { ru: "Чёрно-золотой премиальный стиль.", en: "Black and gold premium style." },
    requiredSeries: "levels",
    requiresAllSeries: false,
    requirement: { ru: "Максимальный уровень серии «Опыт и уровни»", en: "Max level of the XP and levels series" },
    pattern: "crown",
    palette: { bgTop: "#17130c", bgBottom: "#2b2110", accent: "#fbbf24", accent2: "#f59e0b", text: "#fffbeb", muted: "#d6b67a", panel: "#2a2113", track: "#4a3a1e" },
  },
  {
    id: "event",
    title: { ru: "Праздник", en: "Festival" },
    description: { ru: "Тёплый закатный градиент с конфетти.", en: "Warm sunset gradient with confetti." },
    requiredSeries: "events",
    requiresAllSeries: false,
    requirement: { ru: "Максимальный уровень серии «Участник событий»", en: "Max level of the Event participant series" },
    pattern: "confetti",
    palette: { bgTop: "#3b1226", bgBottom: "#6b2331", accent: "#fb923c", accent2: "#f472b6", text: "#fff7ed", muted: "#fdba74", panel: "#441a2d", track: "#6b3040" },
  },
  {
    id: "justice",
    title: { ru: "Справедливость", en: "Justice" },
    description: { ru: "Изумрудно-золотой строгий стиль с печатью.", en: "Strict emerald-gold style with a seal." },
    requiredSeries: "appeals",
    requiresAllSeries: false,
    requirement: { ru: "Максимальный уровень серии «Справедливость»", en: "Max level of the Justice series" },
    pattern: "seal",
    palette: { bgTop: "#0b2119", bgBottom: "#11382b", accent: "#34d399", accent2: "#fbbf24", text: "#ecfdf5", muted: "#86efac", panel: "#0f2e23", track: "#1b4d3b" },
  },
  {
    id: "neon",
    title: { ru: "Неон", en: "Neon" },
    description: { ru: "Неоновый фиолетово-розовый эквалайзер.", en: "Neon violet-pink equalizer." },
    requiredSeries: "music",
    requiresAllSeries: false,
    requirement: { ru: "Максимальный уровень серии «Музыка»", en: "Max level of the Music series" },
    pattern: "vinyl",
    palette: { bgTop: "#160a2b", bgBottom: "#2a0f45", accent: "#e879f9", accent2: "#fb7185", text: "#fdf4ff", muted: "#f0abfc", panel: "#24103c", track: "#3b1b5c" },
  },
  {
    id: "legend",
    title: { ru: "Легенда", en: "Legend" },
    description: { ru: "Голографический стиль за все серии на максимуме.", en: "Holographic style for maxing every series." },
    requiredSeries: null,
    requiresAllSeries: true,
    requirement: { ru: "Все 6 серий достижений на максимальном уровне на одном сервере", en: "All 6 achievement series at max level on one server" },
    pattern: "legend",
    palette: { bgTop: "#07111f", bgBottom: "#0d2b3a", accent: "#22d3ee", accent2: "#fbbf24", text: "#f8fafc", muted: "#a5f3fc", panel: "#0e2435", track: "#17425a" },
  },
];

export const BASE_RANK_CARD_IDS: readonly RankCardId[] = ["classic", "light"];
export const DEFAULT_RANK_CARD: RankCardId = "classic";

const DESIGN_MAP = new Map(RANK_CARD_DESIGNS.map(design => [design.id, design]));

export function rankCardDesign(id: string | null | undefined): RankCardDesign | undefined {
  return id ? DESIGN_MAP.get(id as RankCardId) : undefined;
}

export function isBaseRankCard(id: RankCardId): boolean {
  return BASE_RANK_CARD_IDS.includes(id);
}

export function rankCardIdsInOrder(unlocked: ReadonlySet<RankCardId>): RankCardId[] {
  return RANK_CARD_IDS.filter(id => isBaseRankCard(id) || unlocked.has(id));
}
