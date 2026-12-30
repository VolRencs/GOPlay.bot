import { langQueries } from "../db/statements.ts";
import { createGuildSettingsCache } from "./settings-cache.ts";
import type { Bi, Locale } from "../contracts/locales.ts";

export type { Bi, Locale } from "../contracts/locales.ts";

export function localeFromDiscord(preferred: string | null | undefined): Locale {
  return preferred?.startsWith("en") ? "en" : "ru";
}


const langCache = createGuildSettingsCache<Locale>((guildId) => {
  const row = langQueries.get.get(guildId);
  return row?.lang === "en" ? "en" : "ru";
});

export const guildLang = langCache.get;

const commonMessages = {
  genericError: { ru: "❌ Произошла ошибка. Попробуйте ещё раз.", en: "❌ An error occurred. Please try again." },
  notGuild: { ru: "❌ Команда доступна только на сервере.", en: "❌ This command is only available in a server." },
  noReason: { ru: "Без причины", en: "No reason" },
} as const satisfies Record<string, Bi>;

type CommonKey = keyof typeof commonMessages;

type Translator<M extends Record<string, Bi>> = ((lang: Locale, key: CommonKey | (keyof M & string), vars?: Record<string, string | number>) => string) & {
  readonly messages: M & typeof commonMessages;
};

function makeTr<M extends Record<string, Bi>>(messages: M): Translator<M> {
  const all = { ...commonMessages, ...messages } as M & typeof commonMessages;
  const tr = (lang: Locale, key: CommonKey | (keyof M & string), vars?: Record<string, string | number>): string => {
    let text = all[key as keyof typeof all][lang];
    if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, () => String(v));
    return text;
  };
  return Object.assign(tr, { messages: all });
}

type Tr<K extends string> = (key: K, vars?: Record<string, string | number>) => string;

export function trFor<K extends string>(tr: (lang: Locale, key: K, vars?: Record<string, string | number>) => string, lang: Locale): Tr<K> {
  return (key, vars) => tr(lang, key, vars);
}

export function guildTr<K extends string>(tr: (lang: Locale, key: K, vars?: Record<string, string | number>) => string, guildId: string): Tr<K> {
  return trFor(tr, guildLang(guildId));
}

export const selfRolesTr = makeTr({
  selectPlaceholder: { ru: "Выберите роли", en: "Select roles" },
  roleUnavailable: { ru: "❌ Эта роль недоступна.", en: "❌ This role is unavailable." },
  roleLimitReached: { ru: "❌ Достигнут лимит ролей: {n}.", en: "❌ Role limit reached: {n}." },
  roleRemoved: { ru: "❌ Роль **{role}** снята.", en: "❌ Role **{role}** removed." },
  roleUpdateFail: { ru: "❌ Не удалось обновить роль.", en: "❌ Failed to update the role." },
});

export const tempTr = makeTr({
  panelTitle: { ru: "Управление каналом", en: "Channel controls" },
  panelDesc: { ru: "Вы владелец этого временного канала. Используйте кнопки ниже, чтобы настроить его.", en: "You own this temporary channel. Use the buttons below to configure it." },
  btnRename: { ru: "Переименовать", en: "Rename" },
  btnLimit: { ru: "Лимит участников", en: "Member limit" },
  btnLock: { ru: "Закрыть / открыть", en: "Lock / unlock" },
  btnAllow: { ru: "Разрешить вход", en: "Allow join" },
  btnDeny: { ru: "Запретить вход", en: "Deny join" },
  btnTransfer: { ru: "Передать владение", en: "Transfer ownership" },
  btnDelete: { ru: "Удалить канал", en: "Delete channel" },
  notOwner: { ru: "Только владелец канала может управлять им.", en: "Only the channel owner can manage it." },
  renameDisabled: { ru: "Переименование каналов отключено на сервере.", en: "Channel renaming is disabled on this server." },
  accessDisabled: { ru: "Управление доступом отключено на сервере.", en: "Access control is disabled on this server." },
  closeDisabled: { ru: "Закрытие каналов отключено на сервере.", en: "Channel locking is disabled on this server." },
  manageDisabled: { ru: "Управление каналом отключено на сервере.", en: "Channel management is disabled on this server." },
  channelOpened: { ru: "Канал открыт.", en: "Channel unlocked." },
  channelClosed: { ru: "Канал закрыт.", en: "Channel locked." },
  deleting: { ru: "Канал удаляется.", en: "Deleting channel." },
  emptyName: { ru: "Название не может быть пустым.", en: "Name cannot be empty." },
  actionFailed: { ru: "❌ Не удалось применить изменение в Discord.", en: "❌ Failed to apply the change in Discord." },
  channelDeleted: { ru: "Канал уже удалён.", en: "The channel has already been deleted." },
  renamed: { ru: "Канал переименован в «{name}».", en: "Channel renamed to \"{name}\"." },
  limitRange: { ru: "Лимит должен быть числом от 0 до 99.", en: "Limit must be a number from 0 to 99." },
  limitSet: { ru: "Лимит установлен: {n} участников.", en: "Limit set: {n} members." },
  limitOff: { ru: "Лимит снят.", en: "Limit removed." },
  badUser: { ru: "Укажите корректного пользователя.", en: "Specify a valid user." },
  userNotFound: { ru: "Пользователь не найден на сервере.", en: "User not found on this server." },
  userAllowed: { ru: "<@{id}> получил доступ.", en: "<@{id}> has been granted access." },
  userDenied: { ru: "Доступ для <@{id}> закрыт.", en: "Access for <@{id}> has been revoked." },
  alreadyOwner: { ru: "Это уже владелец канала.", en: "This user is already the owner." },
  targetHasOwnChannel: { ru: "Этот пользователь уже владеет другим временным каналом.", en: "This user already owns another temporary channel." },
  transferred: { ru: "Владение каналом передано <@{id}>.", en: "Channel ownership transferred to <@{id}>." },
  modalRenameTitle: { ru: "Переименовать канал", en: "Rename channel" },
  modalNameLabel: { ru: "Название", en: "Name" },
  modalLimitLabel: { ru: "Лимит (0 — без лимита)", en: "Limit (0 = unlimited)" },
  modalNewOwnerLabel: { ru: "Новый владелец (@упоминание или ID)", en: "New owner (@mention or ID)" },
  modalUserPh: { ru: "Пользователь (@упоминание или ID)", en: "User (@mention or ID)" },
});

export const eventsTr = makeTr({
  notFound: { ru: "Событие не найдено.", en: "Event not found." },
  waitlisted: { ru: "✅ Вы в очереди на это событие.", en: "✅ You are on the waitlist for this event." },
  alreadyJoined: { ru: "ℹ️ Вы уже записаны на это событие.", en: "ℹ️ You are already signed up for this event." },
  joined: { ru: "✅ Вы записаны на событие!", en: "✅ You are signed up!" },
  notRegistered: { ru: "ℹ️ Вы не были записаны на это событие.", en: "ℹ️ You were not signed up for this event." },
  leftWaitlist: { ru: "✅ Вы покинули очередь.", en: "✅ You have left the waitlist." },
  leftPromoted: { ru: "✅ Вы отказались от участия. Освободившееся место занял участник из очереди.", en: "✅ You declined. A waitlisted participant took your spot." },
  left: { ru: "✅ Вы отказались от участия.", en: "✅ You have declined." },
  fldDate: { ru: "🕒 Дата", en: "🕒 Date" },
  fldStatus: { ru: "Статус", en: "Status" },
  fldParticipants: { ru: "👥 Участники", en: "👥 Participants" },
  fldWaitlist: { ru: "⏳ Очередь", en: "⏳ Waitlist" },
  joinedOf: { ru: "{a} из {b}", en: "{a} of {b}" },
  evAlreadyLive: { ru: "Событие уже началось, регистрация закрыта.", en: "The event has already started; registration is closed." },
  evRegClosed: { ru: "Регистрация на это событие закрыта.", en: "Registration for this event is closed." },
  evRegDisabled: { ru: "Регистрация на это событие отключена.", en: "Registration for this event is disabled." },
  evFull: { ru: "Все места заняты.", en: "All spots are taken." },
  reminderTitle: { ru: "Напоминание о событии", en: "Event reminder" },
  onServer: { ru: "на сервере «{s}»", en: "on \"{s}\"" },
  defaultEventWord: { ru: "Событие", en: "Event" },
});

export const commandsTr = makeTr({
  helpTitle: { ru: "Команды бота", en: "Bot commands" },
  accountCreated: { ru: "Аккаунт создан", en: "Account created" },
  joinedAt: { ru: "Присоединился", en: "Joined" },
  serverOwner: { ru: "Владелец", en: "Owner" },
  membersCount: { ru: "Участников", en: "Members" },
  createdAt: { ru: "Создан", en: "Created" },
  channelsCount: { ru: "Каналы", en: "Channels" },
  boostsCount: { ru: "Бустов", en: "Boosts" },
  channelsFormat: { ru: "{t} текстовых · {v} голосовых", en: "{t} text · {v} voice" },
  rolesField: { ru: "Роли", en: "Roles" },
  helpCommand: { ru: "**/{name}** — {desc}", en: "**/{name}** — {desc}" },
});

export const trAppeals = makeTr({
  appealModalTitle: { ru: "Апелляция на наказание", en: "Appeal a punishment" },
  modalReasonLabel: { ru: "Почему наказание стоит отменить?", en: "Why should this punishment be reversed?" },
  modalReasonPh: { ru: "Опишите обстоятельства...", en: "Describe the circumstances..." },
  declinedOk: { ru: "🚫 Хорошо, апелляция по этому наказанию подана не будет.", en: "🚫 Understood, no appeal will be filed for this punishment." },
  appealCreated: { ru: "✅ **Апелляция #{number} создана.** Модераторы сервера рассмотрят её, о решении вы узнаете в этом диалоге.", en: "✅ **Appeal #{number} created.** Server moderators will review it; you'll be notified here." },
  offerTitle: { ru: "⚠️ На сервере **{server}** вам выдано наказание: **{type}**", en: "⚠️ On server **{server}** you received a punishment: **{type}**" },
  offerReason: { ru: "\nПричина: {reason}", en: "\nReason: {reason}" },
  offerBody: { ru: "\nЕсли вы считаете его ошибочным, вы можете подать апелляцию — решение примет модерация сервера.", en: "\nIf you believe this was a mistake, you may file an appeal — server moderators will decide." },
  btnAppeal: { ru: "Подать апелляцию", en: "File an appeal" },
  btnDecline: { ru: "Отказаться", en: "Decline" },
  createFail: { ru: "Не удалось создать апелляцию.", en: "Failed to create the appeal." },
  alreadyDeclined: { ru: "Вы уже отказались от апелляции по этому наказанию.", en: "You already declined to appeal this punishment." },
  duplicateShort: { ru: "На это наказание уже подана апелляция #{n}.", en: "An appeal (#{n}) has already been filed for this punishment." },
  declinedReason: { ru: "Пользователь отказался от апелляции", en: "User declined to appeal" },
  notFound: { ru: "Наказание не найдено.", en: "Punishment not found." },
  notYours: { ru: "Нельзя подать апелляцию на чужое наказание.", en: "You can only appeal your own punishments." },
  reasonTooShort: { ru: "Опишите причину апелляции подробнее (минимум 10 символов).", en: "Please describe the reason in more detail (at least 10 characters)." },
  reasonTooLong: { ru: "Причина апелляции слишком длинная (максимум 4000 символов).", en: "The appeal reason is too long (4000 characters max)." },
  appealNotFound: { ru: "Апелляция не найдена.", en: "Appeal not found." },
  appealClosedAlready: { ru: "Апелляция уже завершена и не может быть изменена.", en: "This appeal is closed and can no longer be changed." },
  alreadyReviewing: { ru: "Апелляция уже на рассмотрении.", en: "This appeal is already under review." },
  serverFallback: { ru: "сервере", en: "the server" },
  dmReviewing: { ru: "🔎 **Апелляция #{n}** на {server} взята в работу модерацией.", en: "🔎 **Appeal #{n}** on {server} is now being reviewed by moderators." },
  dmOutcomeReverted: { ru: "Снят: {label}.", en: "Reverted: {label}." },
  dmOutcomeFailed: { ru: "Снять не удалось: {label}.", en: "Could not revert: {label}." },
  dmOutcomeCancelled: { ru: "Наказание отменено.", en: "The punishment has been cancelled." },
  dmApproved: { ru: "✅ **Апелляция #{n} одобрена** ({server})\nНаказание: **{type}**. {outcome}\nВаша причина: {reason}{comment}", en: "✅ **Appeal #{n} approved** ({server})\nPunishment: **{type}**. {outcome}\nYour message: {reason}{comment}" },
  dmRejected: { ru: "❌ **Апелляция #{n} отклонена** ({server})\nНаказание: **{type}** остаётся в силе.\nВаша причина: {reason}{comment}", en: "❌ **Appeal #{n} rejected** ({server})\nThe punishment: **{type}** remains in effect.\nYour message: {reason}{comment}" },
  dmClosed: { ru: "🚫 **Апелляция #{n} закрыта** ({server}).", en: "🚫 **Appeal #{n} closed** ({server})." },
  dmComment: { ru: "\nКомментарий модератора: {c}", en: "\nModerator comment: {c}" },
});

export const automodTr = makeTr({
  reason: { ru: "Автомодерация: {rule}", en: "AutoMod: {rule}" },
  blocked: { ru: "Сообщение заблокировано автомодерацией: {rule}", en: "Message blocked by AutoMod: {rule}" },
  trapReason: { ru: "Защищённый канал: сообщения разрешены только администраторам", en: "Protected channel: only administrators may write here" },
  trapTitle: { ru: "Trap-канал", en: "Trap channel" },
  noActions: { ru: "Только блокировка", en: "Block only" },
});

export const levelsTr = makeTr({
  disabled: { ru: "Система уровней на этом сервере выключена.", en: "The level system is disabled on this server." },
  memberNotFound: { ru: "❌ Участник не найден на сервере.", en: "❌ Member not found on this server." },
  title: { ru: "Уровень {user}", en: "{user}'s level" },
  fieldLevel: { ru: "Уровень", en: "Level" },
  fieldProgress: { ru: "Прогресс", en: "Progress" },
  fieldTotalXp: { ru: "Всего XP", en: "Total XP" },
  fieldMessages: { ru: "Сообщений", en: "Messages" },
  fieldVoice: { ru: "В голосе", en: "Voice time" },
  fieldRank: { ru: "Место в топе", en: "Server rank" },
  rankValue: { ru: "#{rank}", en: "#{rank}" },
  progressValue: { ru: "{a} / {b} XP", en: "{a} / {b} XP" },
  maxLevelValue: { ru: "Максимальный уровень", en: "Max level" },
  voiceTime: { ru: "{h} ч {m} мин", en: "{h}h {m}m" },
  topTitle: { ru: "🏆 Топ сервера по XP", en: "🏆 XP leaderboard" },
  topEmpty: { ru: "Пока никто не заработал XP.", en: "No one has earned XP yet." },
  topLine: { ru: "{rank}. {user} — уровень {level} · {xp} XP", en: "{rank}. {user} — level {level} · {xp} XP" },
  levelUp: { ru: "🎉 {user} достиг **{level}** уровня на сервере «{server}»!", en: "🎉 {user} reached level **{level}** on \"{server}\"!" },
});

export const trModeration = makeTr({
  noPermsTarget: { ru: "❌ Нельзя управлять этим пользователем: проверьте иерархию ролей.", en: "❌ Cannot moderate this user: check role hierarchy." },
  noPermsSelf: { ru: "❌ Недостаточно прав для этой команды.", en: "❌ You don't have permission to use this command." },
  noPermsGeneric: { ru: "❌ У бота недостаточно прав или ресурс был удалён.", en: "❌ The bot lacks permissions or the resource was deleted." },
  warnListEmpty: { ru: "Активных предупреждений нет.", en: "No active warnings." },
  clearwarnNeedTarget: { ru: "Укажите пользователя (user) или включите снятие всех предупреждений сервера (all).", en: "Specify a user (user) or enable clearing all server warnings (all)." },
  clearwarnExclusive: { ru: "Выберите что-то одно: пользователя (user) или все предупреждения сервера (all).", en: "Pick one: a user (user) or all server warnings (all)." },
  clearwarnNoneUser: { ru: "У пользователя {user} нет предупреждений.", en: "{user} has no warnings." },
  clearwarnDone: { ru: "✅ Снято предупреждений: {n}{target}.", en: "✅ Warnings cleared: {n}{target}." },
  targetAll: { ru: " (все на сервере)", en: " (whole server)" },
  purgeDone: { ru: "✅ Удалено {n}; сообщения старше 14 дней пропущены.", en: "✅ Deleted {n}; messages older than 14 days were skipped." },
  needTextChannel: { ru: "❌ Нужен текстовый канал.", en: "❌ A text channel is required." },
  channelUpdated: { ru: "✅ Настройки канала обновлены.", en: "✅ Channel settings updated." },
  done: { ru: "✅ {command}: {user}", en: "✅ {command}: {user}" },
});

export const musicTr = makeTr({
  wrongChannel: { ru: "❌ Эта команда работает только в канале <#{channel}>.", en: "❌ This command only works in <#{channel}>." },
  noRoles: { ru: "❌ Использовать /play могут только пользователи с определённой ролью.", en: "❌ /play is restricted to members with a specific role." },
  notInVoice: { ru: "🔊 Зайдите в голосовой канал, чтобы включить музыку.", en: "🔊 Join a voice channel first to play music." },
  voiceNotAllowed: { ru: "🔊 Подключаться можно только к разрешённым каналам: {channels}", en: "🔊 The bot can only join these channels: {channels}" },
  missingMusicBackend: { ru: "❌ Не удалось загрузить нативный модуль ytrust — воспроизведение недоступно. Администратору: выполните `pnpm install` и проверьте, что хостинг — Linux x64 с glibc 2.35+.", en: "❌ Could not load the native ytrust module — playback is unavailable. Admin: run `pnpm install` and make sure the host is Linux x64 with glibc 2.35+." },
  missingFfmpeg: { ru: "❌ На хостинге не установлен ffmpeg — воспроизведение недоступно. Сообщите администратору бота.", en: "❌ ffmpeg is not installed on the host — playback is unavailable. Please notify the bot administrator." },
  missingOpus: { ru: "❌ Кодек ffmpeg на сервере собран без поддержки Opus (libopus) — воспроизведение недоступно. Администратору: установите полный ffmpeg (например, apt install ffmpeg).", en: "❌ The server's ffmpeg is built without Opus support (libopus) — playback is unavailable. Admin: install a full ffmpeg build (e.g., apt install ffmpeg)." },
  noConnectAccess: { ru: "❌ Не могу зайти в <#{channel}>: не хватает права «Подключаться».", en: "❌ I cannot join <#{channel}>: the \"Connect\" permission is missing." },
  noSpeakAccess: { ru: "❌ Не могу играть в <#{channel}>: не хватает права «Говорить».", en: "❌ I cannot play audio in <#{channel}>: the \"Speak\" permission is missing." },
  invalidQuery: { ru: "❌ Не удалось загрузить видео по этой ссылке.", en: "❌ Could not load a video from this link." },
  unsupportedUrl: { ru: "❌ Поддерживаются только ссылки YouTube (youtube.com / youtu.be).", en: "❌ Only YouTube links (youtube.com / youtu.be) are supported." },
  botCheck: { ru: "❌ YouTube требует подтверждение для этого сервера/хоста. Администратору: настройте cookies через `YTRUST_COOKIES=/path/to/cookies.txt` (файл не коммитьте в git).", en: "❌ YouTube requires verification for this host. Admin: configure cookies with `YTRUST_COOKIES=/path/to/cookies.txt` (keep the file out of git)." },
  ageRestricted: { ru: "❌ Видео имеет возрастное ограничение. Администратору: настройте `YTRUST_COOKIES`.", en: "❌ This video is age-restricted. Admin: configure `YTRUST_COOKIES`." },
  privateVideo: { ru: "❌ Это приватное видео — воспроизведение недоступно.", en: "❌ This is a private video — playback is unavailable." },
  unavailable: { ru: "❌ Видео недоступно: удалено, скрыто или заблокировано.", en: "❌ The video is unavailable: removed, hidden or blocked." },
  noAudio: { ru: "❌ В этом видео нет аудиодорожки.", en: "❌ This video has no audio track." },
  cookiesError: { ru: "❌ Не удалось загрузить cookies для ytrust. Администратору: проверьте `YTRUST_COOKIES` / `YTRUST_COOKIES_FROM_BROWSER`.", en: "❌ Could not load cookies for ytrust. Admin: check `YTRUST_COOKIES` / `YTRUST_COOKIES_FROM_BROWSER`." },
  networkError: { ru: "❌ Не удалось связаться с YouTube. Попробуйте позже.", en: "❌ Could not reach YouTube. Please try again later." },
  challengeFailed: { ru: "❌ Не удалось извлечь аудио этого видео. Попробуйте другое или обновите ytrust.", en: "❌ Could not extract audio for this video. Try another one or update ytrust." },
  tooLong: { ru: "❌ Трек длиннее лимита (2 часа).", en: "❌ The track exceeds the length limit (2 hours)." },
  queueFull: { ru: "❌ Очередь переполнена (максимум {max}).", en: "❌ The queue is full ({max} max)." },
  playlistAdded: { ru: "✅ Из плейлиста «{title}» добавлено треков: {n}.", en: "✅ Added {n} tracks from the \"{title}\" playlist." },
  playlistLimitedOff: { ru: "🔒 На сервере отключены плейлисты — добавлен только 1 трек: **{title}**.", en: "🔒 Playlists are disabled on this server — only 1 track was added: **{title}**." },
  playlistLimitedRole: { ru: "🔒 Плейлисты доступны только разрешённым ролям — добавлен только 1 трек: **{title}**.", en: "🔒 Playlists are restricted to specific roles — only 1 track was added: **{title}**." },
  addedToQueue: { ru: "✅ Добавлено в очередь: **{title}** (место {position}).", en: "✅ Queued: **{title}** (position {position})." },
  nowPlaying: { ru: "▶️ Сейчас играет: **{title}**", en: "▶️ Now playing: **{title}**" },
  launching: { ru: "▶️ Запускаю трек… название появится в панели.", en: "▶️ Starting the track… its title will appear on the panel." },
  stoppedAndLeft: { ru: "⏹️ Воспроизведение остановлено, очередь очищена, выхожу из канала.", en: "⏹️ Playback stopped, queue cleared, leaving the channel." },
  queueEmpty: { ru: "Очередь пуста. Добавьте треки через /play.", en: "The queue is empty. Add tracks with /play." },
  queueHeader: { ru: "🎵 Очередь ({n}):", en: "🎵 Queue ({n}):" },
  queueNow: { ru: "▶️ **Сейчас:** {title}", en: "▶️ **Now:** {title}" },
  panelRequestedBy: { ru: "Заказал", en: "Requested by" },
  panelLoopField: { ru: "Повтор", en: "Loop" },
  panelLoopOff: { ru: "выкл", en: "off" },
  panelLoopTrack: { ru: "трек", en: "track" },
  panelLoopQueue: { ru: "очередь", en: "queue" },
  panelUpNextCount: { ru: "**Дальше в очереди · {n}**", en: "**Up next · {n}**" },
  panelQueueEmptyNote: { ru: "Очередь пуста — добавьте треки через /play.", en: "The queue is empty — add tracks with /play." },
  btnResume: { ru: "▶️ Продолжить", en: "▶️ Resume" },
  btnPause: { ru: "⏸️ Пауза", en: "⏸️ Pause" },
  btnSkip: { ru: "⏭️ Пропустить", en: "⏭️ Skip" },
  btnShuffle: { ru: "🔀 Перемешать", en: "🔀 Shuffle" },
  btnLoop: { ru: "🔁 Повтор", en: "🔁 Loop" },
  btnQueue: { ru: "📋 Очередь", en: "📋 Queue" },
  btnStop: { ru: "⏹️ Выйти", en: "⏹️ Leave" },
  notController: { ru: "⛔ Управлять может только автор текущего трека или администратор.", en: "⛔ Only the current track's requester or a server admin can use these buttons." },
  btnRemove: { ru: "🗑 Убрать трек", en: "🗑 Remove track" },
  btnMove: { ru: "↕️ Переместить", en: "↕️ Move" },
  notAdmin: { ru: "⛔ Управлять очередью могут только администраторы сервера.", en: "⛔ Only server admins can manage the queue." },
  selectRemoveHeader: { ru: "Выберите треки для удаления:", en: "Select tracks to remove:" },
  selectMoveTrack: { ru: "Какой трек переместить?", en: "Which track to move?" },
  selectMovePosition: { ru: "Куда поставить «{title}»?", en: "Where to place \"{title}\"?" },
  moveToPosition: { ru: "На позицию {n}", en: "To position {n}" },
  moveToEnd: { ru: "В конец очереди", en: "To the end of the queue" },
  removedDone: { ru: "🗑 Удалено из очереди: {n}.", en: "🗑 Removed from the queue: {n}." },
  movedDone: { ru: "↕️ «{title}» теперь на позиции {n}.", en: "↕️ \"{title}\" is now at position {n}." },
  queueChanged: { ru: "ℹ️ Очередь изменилась, пока меню было открыто. Попробуйте ещё раз.", en: "ℹ️ The queue changed while the menu was open. Please try again." },
  queueTruncatedNote: { ru: "_Показаны первые позиции очереди._", en: "_Showing only the first queue entries._" },
  queuePage: { ru: "Страница {page} из {pages}", en: "Page {page} of {pages}" },
  queuePrev: { ru: "Назад", en: "Previous" },
  queueNext: { ru: "Вперёд", en: "Next" },
  playerGone: { ru: "ℹ️ Плеер сейчас не активен.", en: "ℹ️ The player is not active right now." },
});

export const achievementsTr = makeTr({
  announceTier: { ru: "🏆 {user} открыл достижение «{title}» — {series}, уровень {tier}.", en: "🏆 {user} unlocked achievement \"{title}\" — {series}, level {tier}." },
  announceMax: { ru: "🏆 {user} полностью выполнил серию «{series}» и открыл карточку «{card}»!", en: "🏆 {user} maxed the \"{series}\" series and unlocked the \"{card}\" card!" },
  rankError: { ru: "❌ Не удалось подготовить карточку ранга. Попробуйте позже.", en: "❌ Could not prepare the rank card. Please try again later." },
});

export const rankTr = makeTr({
  cardLevel: { ru: "Ур. {level}", en: "Lv. {level}" },
  cardRank: { ru: "#{rank} в топе", en: "#{rank} on the board" },
  cardXp: { ru: "{current} / {needed} XP", en: "{current} / {needed} XP" },
  cardMessages: { ru: "Сообщения", en: "Messages" },
  cardVoice: { ru: "Голос", en: "Voice" },
  cardTracks: { ru: "Треки", en: "Tracks" },
  cardAchievements: { ru: "Достижения", en: "Achievements" },
  cardHours: { ru: "{n} ч", en: "{n} h" },
  cardMinutes: { ru: "{n} мин", en: "{n} min" },
});
