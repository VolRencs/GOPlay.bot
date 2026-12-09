import type { Bi, Locale } from "./i18n/core.ts";
import { MAX_MUSIC_LEAVE_SECONDS, MIN_MUSIC_LEAVE_SECONDS } from "./constants.ts";

export const punishmentLabelsM: Record<string, Bi> = {
  warn: { ru: "Предупреждение", en: "Warning" },
  timeout: { ru: "Тайм-аут", en: "Timeout" },
  kick: { ru: "Кик", en: "Kick" },
  ban: { ru: "Бан", en: "Ban" },
  untimeout: { ru: "Снятие тайм-аута", en: "Timeout removal" },
  automod: { ru: "Автомодерация", en: "AutoMod" },
};
export const punishmentLabels: Record<string, string> = Object.fromEntries(Object.entries(punishmentLabelsM).map(([k, v]) => [k, v.ru]));
export const punishmentLabel = (lang: Locale, key: string): string => punishmentLabelsM[key]?.[lang] ?? key;

export const roleStyleLabels: Record<string, string> = { buttons: "Кнопки", select: "Меню выбора", reaction: "Реакции" };
export const roleModeLabels: Record<string, string> = { toggle: "Переключение", add: "Только выдача", remove: "Только снятие" };

const moderationLabelsM: Record<string, Bi> = {
  warn: { ru: "Предупреждения", en: "Warnings" },
  timeout: { ru: "Тайм-ауты", en: "Timeouts" },
  kick: { ru: "Кики", en: "Kicks" },
  ban: { ru: "Баны", en: "Bans" },
  untimeout: { ru: "Снятие тайм-аута", en: "Timeout removals" },
  automod: { ru: "Автомодерация", en: "AutoMod" },
};
export const moderationLabel = (lang: Locale, key: string): string => moderationLabelsM[key]?.[lang] ?? key;

const appealStatusMetaM: Record<string, { label: Bi }> = {
  pending: { label: { ru: "Ожидает", en: "Pending" } },
  reviewing: { label: { ru: "На рассмотрении", en: "Reviewing" } },
  approved: { label: { ru: "Одобрена", en: "Approved" } },
  rejected: { label: { ru: "Отклонена", en: "Rejected" } },
  closed: { label: { ru: "Закрыта", en: "Closed" } },
  declined: { label: { ru: "Отказался пользователь", en: "Declined by user" } },
};
export const appealStatusMeta: Record<string, { label: string }> = Object.fromEntries(Object.entries(appealStatusMetaM).map(([k, v]) => [k, { label: v.label.ru }]));

export const eventStatusMetaM: Record<string, { label: Bi }> = {
  scheduled: { label: { ru: "Запланировано", en: "Scheduled" } },
  live: { label: { ru: "Идёт сейчас", en: "Live now" } },
  completed: { label: { ru: "Завершено", en: "Completed" } },
  cancelled: { label: { ru: "Отменено", en: "Cancelled" } },
};
export const eventStatusMeta: Record<string, { label: string }> = Object.fromEntries(Object.entries(eventStatusMetaM).map(([k, v]) => [k, { label: v.label.ru }]));

type LogGroup = { title: string; items: readonly (readonly [string, string, string, string])[] };
export const logGroups: LogGroup[] = [
  { title: "Участники", items: [["member_join", "Присоединился к серверу", "Участник присоединился", "Member joined"], ["member_leave", "Покинул сервер", "Участник покинул сервер", "Member left"], ["member_roles", "Изменение ролей", "Роли участника изменены", "Member roles changed"], ["member_ban", "Участник забанен", "Участник забанен", "Member banned"], ["member_unban", "Участник разбанен", "Участник разбанен", "Member unbanned"], ["member_kick", "Участник исключён", "Участник исключён", "Member kicked"], ["member_timeout", "Тайм-аут выдан или снят", "Тайм-аут изменён", "Timeout changed"], ["member_warn", "Выдано предупреждение", "Предупреждение выдано", "Warning issued"], ["member_warn_clear", "Предупреждения сняты", "Предупреждения сняты", "Warnings cleared"]] },
  { title: "Сообщения", items: [["message_delete", "Сообщение удалено", "Сообщение удалено", "Message deleted"], ["message_edit", "Сообщение изменено", "Сообщение изменено", "Message edited"], ["message_purge", "Очистка канала (purge)", "Сообщения очищены", "Messages purged"]] },
  { title: "Сервер", items: [["channel_create", "Канал создан", "Канал создан", "Channel created"], ["channel_delete", "Канал удален", "Канал удалён", "Channel deleted"], ["automod", "Срабатывание автомодерации", "Автомодерация", "AutoMod"]] },
];
export const logKeys: readonly string[] = logGroups.flatMap(group => group.items.map(([key]) => key));
const logTitlesByLang: Record<Locale, Record<string, string>> = {
  ru: Object.fromEntries(logGroups.flatMap(group => group.items.map(([key, , title]) => [key, title]))),
  en: Object.fromEntries(logGroups.flatMap(group => group.items.map(([key, , , titleEn]) => [key, titleEn]))),
};
export const logTitleFor = (lang: Locale, type: string): string => logTitlesByLang[lang][type] ?? type;

export type CleanupTarget = "audit" | "appeals" | "warns" | "stats" | "events" | "levels";
export const cleanupTargetsM: { key: CleanupTarget; label: Bi; description: Bi; confirm: Bi; done: Bi }[] = [
  { key: "audit", label: { ru: "Журнал изменений", en: "Change log" }, description: { ru: "Все записи о том, кто и что менял в настройках.", en: "All records of who changed what in settings." }, confirm: { ru: "Очистить журнал изменений? Это действие нельзя отменить.", en: "Clear the change log? This cannot be undone." }, done: { ru: "Журнал изменений очищен.", en: "Change log cleared." } },
  { key: "appeals", label: { ru: "Апелляции", en: "Appeals" }, description: { ru: "Все поданные апелляции и их история. Счётчик апелляций сервера начнётся заново.", en: "All filed appeals and their history. The server appeal counter restarts." }, confirm: { ru: "Удалить все апелляции сервера? Это действие нельзя отменить.", en: "Delete all server appeals? This cannot be undone." }, done: { ru: "Все апелляции сервера удалены.", en: "All server appeals deleted." } },
  { key: "warns", label: { ru: "Предупреждения", en: "Warnings" }, description: { ru: "Все предупреждения (warn) и связанные с ними апелляции.", en: "All warnings and their related appeals." }, confirm: { ru: "Удалить все предупреждения сервера? Это действие нельзя отменить.", en: "Delete all server warnings? This cannot be undone." }, done: { ru: "Все предупреждения сервера удалены.", en: "All server warnings deleted." } },
  { key: "stats", label: { ru: "Статистика", en: "Statistics" }, description: { ru: "Данные статистики: сообщения и участники за все периоды. История модерации не затрагивается.", en: "Statistics data: messages and members for all periods. Moderation history is not affected." }, confirm: { ru: "Удалить статистику сервера? Это действие нельзя отменить.", en: "Delete server statistics? This cannot be undone." }, done: { ru: "Статистика сервера удалена.", en: "Server statistics deleted." } },
  { key: "levels", label: { ru: "Уровни и опыт", en: "Levels and XP" }, description: { ru: "Накопленный опыт и уровни всех участников.", en: "Accumulated XP and levels of all members." }, confirm: { ru: "Сбросить уровни и опыт всех участников? Это действие нельзя отменить.", en: "Reset all member levels and XP? This cannot be undone." }, done: { ru: "Уровни и опыт всех участников сброшены.", en: "All member levels and XP have been reset." } },
  { key: "events", label: { ru: "События", en: "Events" }, description: { ru: "Все события сервера, их участники и запланированные напоминания.", en: "All server events, participants and scheduled reminders." }, confirm: { ru: "Удалить все события сервера? Это действие нельзя отменить.", en: "Delete all server events? This cannot be undone." }, done: { ru: "Все события сервера удалены.", en: "All server events deleted." } },
];
export const cleanupTargets: { key: CleanupTarget; label: string; description: string; confirm: string; done: string }[] = cleanupTargetsM.map(t => ({ key: t.key, label: t.label.ru, description: t.description.ru, confirm: t.confirm.ru, done: t.done.ru }));

export function clampMusicSeconds(seconds: number): number {
  return seconds === 0 ? 0 : Math.max(MIN_MUSIC_LEAVE_SECONDS, Math.min(MAX_MUSIC_LEAVE_SECONDS, seconds));
}
