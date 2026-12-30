import type { Component } from "svelte";
import {
  BarChart3, CalendarDays, Gavel, History, Image, Medal, Mic2, Music, ScrollText, Settings, ShieldCheck, Sparkles, Tags, Trophy,
  type LucideIcon,
} from "@lucide/svelte";

export type TabKey = "stats" | "welcome" | "automod" | "roles" | "levels" | "achievements" | "embeds" | "music" | "events" | "logging" | "tempchannels" | "appeals" | "audit" | "settings";
type TabMeta = { nav: string; title: string; description: string; icon: LucideIcon };

export const TAB_DEFS: Record<TabKey, TabMeta> = {
  stats: { nav: "Статистика", title: "Статистика сервера", description: "Активность, участники и действия модерации за выбранный период.", icon: BarChart3 },
  welcome: { nav: "Приветствие", title: "Приветствие", description: "Текст, оформление и персональная картинка для входа и прощания.", icon: Sparkles },
  automod: { nav: "Автомодерация", title: "Автомодерация", description: "Discord AutoMod, фильтры бота, исключения и trap-канал.", icon: ShieldCheck },
  roles: { nav: "Роли", title: "Самовыдача ролей", description: "Панели с кнопками, меню и реакциями, а также автороль при входе.", icon: Tags },
  levels: { nav: "Уровни", title: "Уровни и опыт", description: "Начисление XP, награды за уровни и уведомления о повышении.", icon: Medal },
  achievements: { nav: "Достижения", title: "Достижения", description: "Серии достижений, уведомления и стили карточек /rank.", icon: Trophy },
  embeds: { nav: "Embeds", title: "Конструктор embeds", description: "Шаблоны сообщений, медиа и публикация в каналы сервера.", icon: Image },
  music: { nav: "Музыка", title: "Музыка", description: "Доступ к /play, разрешённые каналы и автовыход плеера.", icon: Music },
  events: { nav: "События", title: "События", description: "Ивенты, регистрация, очередь ожидания и напоминания участникам.", icon: CalendarDays },
  logging: { nav: "Логи", title: "Логирование", description: "Канал журнала и категории событий, которые нужно записывать.", icon: ScrollText },
  tempchannels: { nav: "Временные каналы", title: "Временные каналы", description: "Шаблоны приватных голосовых комнат и права их владельцев.", icon: Mic2 },
  appeals: { nav: "Апелляции", title: "Апелляции", description: "Оспаривание наказаний, комментарии модераторов и статусы.", icon: Gavel },
  audit: { nav: "Журнал изменений", title: "Журнал изменений", description: "Кто и когда менял настройки сервера в панели.", icon: History },
  settings: { nav: "Настройки", title: "Настройки", description: "Язык бота и очистка данных сервера.", icon: Settings },
};

export const TAB_GROUPS: readonly { label: string; keys: readonly TabKey[] }[] = [
  { label: "Обзор", keys: ["stats", "audit", "settings"] },
  { label: "Сообщество", keys: ["welcome", "roles", "levels", "achievements", "events"] },
  { label: "Модерация", keys: ["automod", "logging", "appeals", "tempchannels"] },
  { label: "Контент", keys: ["embeds", "music"] },
];

export function isTabKey(value: string): value is TabKey { return Object.hasOwn(TAB_DEFS, value); }

const cache = new Map<TabKey, Component>();
const loaders: Record<TabKey, () => Promise<{ default: Component }>> = {
  stats: () => import("./StatsPanel.svelte") as Promise<{ default: Component }>,
  welcome: () => import("./WelcomePanel.svelte") as Promise<{ default: Component }>,
  automod: () => import("./AutomodTab.svelte") as Promise<{ default: Component }>,
  roles: () => import("./RolesPanel.svelte") as Promise<{ default: Component }>,
  levels: () => import("./LevelsPanel.svelte") as Promise<{ default: Component }>,
  achievements: () => import("./AchievementsPanel.svelte") as Promise<{ default: Component }>,
  embeds: () => import("./EmbedsPanel.svelte") as Promise<{ default: Component }>,
  music: () => import("./MusicSettingsCard.svelte") as Promise<{ default: Component }>,
  events: () => import("./EventsPanel.svelte") as Promise<{ default: Component }>,
  logging: () => import("./LoggingPanel.svelte") as Promise<{ default: Component }>,
  tempchannels: () => import("./TempChannelsPanel.svelte") as Promise<{ default: Component }>,
  appeals: () => import("./AppealsPanel.svelte") as Promise<{ default: Component }>,
  audit: () => import("./AuditPanel.svelte") as Promise<{ default: Component }>,
  settings: () => import("./SettingsTab.svelte") as Promise<{ default: Component }>,
};

export async function loadPanel(tab: TabKey): Promise<Component> {
  const cached = cache.get(tab);
  if (cached) return cached;
  const component = (await loaders[tab]()).default;
  cache.set(tab, component);
  return component;
}
