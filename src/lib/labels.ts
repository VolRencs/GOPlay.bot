import type { Bi, Locale } from "./i18n.ts";

type PunishmentKey = "none" | "warn" | "timeout" | "kick" | "ban" | "untimeout" | "automod";
export const punishmentLabelsM: Record<PunishmentKey, Bi> = {
  none: { ru: "Только удалить / заблокировать", en: "Delete / block only" },
  warn: { ru: "Предупреждение", en: "Warning" },
  timeout: { ru: "Тайм-аут", en: "Timeout" },
  kick: { ru: "Кик", en: "Kick" },
  ban: { ru: "Бан", en: "Ban" },
  untimeout: { ru: "Снятие тайм-аута", en: "Timeout removal" },
  automod: { ru: "Автомодерация", en: "AutoMod" },
};
export const punishmentLabel = (lang: Locale, key: string): string => (punishmentLabelsM as Record<string, Bi>)[key]?.[lang] ?? key;

const moderationCountLabelsM: Record<string, Bi> = {
  warn: { ru: "Предупреждения", en: "Warnings" },
  timeout: { ru: "Тайм-ауты", en: "Timeouts" },
  kick: { ru: "Кики", en: "Kicks" },
  ban: { ru: "Баны", en: "Bans" },
  untimeout: { ru: "Снятие тайм-аута", en: "Timeout removals" },
  automod: { ru: "Автомодерация", en: "AutoMod" },
};
export const moderationCountLabel = (lang: Locale, key: string): string => moderationCountLabelsM[key]?.[lang] ?? key;

export const roleStyleLabels: Record<string, string> = { buttons: "Кнопки", select: "Меню выбора", reaction: "Реакции" };
export const roleModeLabels: Record<string, string> = { toggle: "Переключение", add: "Только выдача", remove: "Только снятие" };

type StatusMeta = { label: Bi; tone: string };
export const appealStatusMeta: Record<string, StatusMeta> = {
  pending: { label: { ru: "Ожидает", en: "Pending" }, tone: "pill-info" },
  reviewing: { label: { ru: "На рассмотрении", en: "Reviewing" }, tone: "pill-accent" },
  approved: { label: { ru: "Одобрена", en: "Approved" }, tone: "pill-ok" },
  rejected: { label: { ru: "Отклонена", en: "Rejected" }, tone: "pill-err" },
  closed: { label: { ru: "Закрыта", en: "Closed" }, tone: "" },
  declined: { label: { ru: "Отказался пользователь", en: "Declined by user" }, tone: "pill-dim" },
};
export const eventStatusMeta: Record<string, StatusMeta> = {
  scheduled: { label: { ru: "Запланировано", en: "Scheduled" }, tone: "pill-info" },
  live: { label: { ru: "Идёт сейчас", en: "Live now" }, tone: "pill-ok" },
  completed: { label: { ru: "Завершено", en: "Completed" }, tone: "pill-accent" },
  cancelled: { label: { ru: "Отменено", en: "Cancelled" }, tone: "pill-err" },
};

export type CleanupTarget = "audit" | "appeals" | "warns" | "stats" | "events" | "levels" | "achievements";
export const cleanupTargetsM: { key: CleanupTarget; label: Bi; description: Bi; confirm: Bi; done: Bi }[] = [
  { key: "audit", label: { ru: "Журнал изменений", en: "Change log" }, description: { ru: "Все записи о том, кто и что менял в настройках.", en: "All records of who changed what in settings." }, confirm: { ru: "Очистить журнал изменений? Это действие нельзя отменить.", en: "Clear the change log? This cannot be undone." }, done: { ru: "Журнал изменений очищен.", en: "Change log cleared." } },
  { key: "appeals", label: { ru: "Апелляции", en: "Appeals" }, description: { ru: "Все поданные апелляции и их история. Счётчик апелляций сервера начнётся заново.", en: "All filed appeals and their history. The server appeal counter restarts." }, confirm: { ru: "Удалить все апелляции сервера? Это действие нельзя отменить.", en: "Delete all server appeals? This cannot be undone." }, done: { ru: "Все апелляции сервера удалены.", en: "All server appeals deleted." } },
  { key: "warns", label: { ru: "Предупреждения", en: "Warnings" }, description: { ru: "Все предупреждения (warn) и связанные с ними апелляции.", en: "All warnings and their related appeals." }, confirm: { ru: "Удалить все предупреждения сервера? Это действие нельзя отменить.", en: "Delete all server warnings? This cannot be undone." }, done: { ru: "Все предупреждения сервера удалены.", en: "All server warnings deleted." } },
  { key: "stats", label: { ru: "Статистика", en: "Statistics" }, description: { ru: "Данные статистики: сообщения и участники за все периоды. История модерации не затрагивается.", en: "Statistics data: messages and members for all periods. Moderation history is not affected." }, confirm: { ru: "Удалить статистику сервера? Это действие нельзя отменить.", en: "Delete server statistics? This cannot be undone." }, done: { ru: "Статистика сервера удалена.", en: "Server statistics deleted." } },
  { key: "achievements", label: { ru: "Достижения", en: "Achievements" }, description: { ru: "Прогресс достижений на сервере. Открытые стили карточек сохраняются на аккаунте.", en: "Achievement progress on the server. Unlocked card styles stay on your account." }, confirm: { ru: "Сбросить достижения всех участников на этом сервере? Это действие нельзя отменить.", en: "Reset all member achievements on this server? This cannot be undone." }, done: { ru: "Достижения сервера сброшены.", en: "Server achievements have been reset." } },
  { key: "levels", label: { ru: "Уровни и опыт", en: "Levels and XP" }, description: { ru: "Накопленный опыт и уровни всех участников.", en: "Accumulated XP and levels of all members." }, confirm: { ru: "Сбросить уровни и опыт всех участников? Это действие нельзя отменить.", en: "Reset all member levels and XP? This cannot be undone." }, done: { ru: "Уровни и опыт всех участников сброшены.", en: "All member levels and XP have been reset." } },
  { key: "events", label: { ru: "События", en: "Events" }, description: { ru: "Все события сервера, их участники и запланированные напоминания.", en: "All server events, participants and scheduled reminders." }, confirm: { ru: "Удалить все события сервера? Это действие нельзя отменить.", en: "Delete all server events? This cannot be undone." }, done: { ru: "Все события сервера удалены.", en: "All server events deleted." } },
];

export const AUDIT_SECTION = {
  appeals: "Апелляции",
  automod: "Автомодерация",
  embeds: "Embeds",
  events: "События",
  logging: "Логи",
  welcome: "Приветствие",
  roles: "Роли",
  tempchannels: "Временные каналы",
  cleanup: "Очистка",
  settings: "Настройки",
  music: "Музыка",
  levels: "Уровни",
  achievements: "Достижения",
} as const;

export const AUDIT_SECTIONS = Object.values(AUDIT_SECTION);
