# Архитектура GOPlay.bot

Документ фиксирует границы слоёв и правила. Часть правил проверяется типами и тестами; отдельного import-boundary линтера пока нет.

## Процессы

- `src/bot/index.ts` — Discord-бот (один процесс).
- `src/routes/` — SvelteKit: лендинг, дашборд (центр управления с разделом администрирования), API (`+server.ts`).
- Оба процесса используют один SQLite-файл (`DATABASE_PATH`, по умолчанию `data/bot.sqlite`).
- WAL включён; запись из веб-процесса и бота сериализуется SQLite.

## Слои

```text
src/contracts/   DTO и парсеры входных данных (без SvelteKit и discord.js)
src/db/          подключение, миграции, подготовленные запросы, строки
src/lib/         доменная логика и интеграции
src/bot/         Discord-рантайм и модули
src/components/  Svelte-компоненты и *.svelte.ts
src/routes/      маршруты SvelteKit (+page.svelte, +server.ts)
src/settings/    реестр секций настроек
src/styles/      base.css (токены/темы/общее), dashboard.css, pages.css, landing.css
scripts/         миграция auth и запуск веба + бота
test/            node:test тесты
```

Правила импорта:

- `contracts` не импортирует `db`, `bot`, `app`.
- UI-компоненты и `*.svelte.ts` не импортируют `node:*`, `db`, `bot`.
- `bot` не импортирует `svelte`, `@sveltejs/kit`, `$app/*`.
- `lib` и `settings` не импортируют `bot/*`.
- `web`-маршруты не импортируют `bot/*` и `db/*` (только через сервисы `lib/*`).
- Общие типы локали (`Locale`, `Bi`) живут в `src/contracts/locales.ts`; `lib/i18n.ts` их реэкспортирует, чтобы контракты не тянули `db`.

## Настройки

- Одна секция = один `SettingsSection` в общем реестре `src/settings/index.ts`:
  `load`, `parse`, `validate`, `view`, `save`, аудит-секция и префикс. Рядом живут
  `*State`/`*View` и guild-кэши секции, чтобы не плодить отдельные файлы-прослойки.
- Поля настроек описываются общими правилами из `src/contracts/fields.ts`:
  `parseSchema()` + `field.boolean/integer/string/enumOf/snowflakeOrNull/
  snowflakeList/object/custom`. Секции используют эти схемы в `parse`-функциях
  `contracts/*`, а загрузка/сохранение остаются явными из-за разных таблиц и
  вложенных структур.
- Все обычные секции обслуживает один динамический роут
  `src/routes/api/guilds/[guildId]/[section]/+server.ts` через
  `settingsGetRoute(section)` и `settingsPutRoute(section)`; отдельные файлы на
  секцию не создаются. Исключение — `welcome`: у него статический роут
  `welcome/+server.ts`, потому что там же живут загрузка и удаление фона. Ключи
  совпадают с `SETTINGS_KEYS` из `#contracts/dashboard.ts`.
- Все настройки сохраняются через `settingsPutRoute` → `handleSettingsPut`
  (`src/lib/settings-route.ts`): транзакция, keyed-lock, дифф, аудит и
  `bumpSettingsVersion`. Валидаторы секций бросают `ApiError` и не возвращают `Response`.
- Кастомные маршруты (automod, roles, embeds, welcome, cleanup) пишут через
  `commitGuildChange` (`src/lib/dashboard-audit.ts`); аудит передаётся в `afterWrite`
  со `strict=true`, когда он не зависит от уже выполненных внешних операций Discord.
  Events, appeals и создание новой панели ролей фиксируют аудит после Discord-действий;
  удаление embed/панели ролей пишет аудит в той же транзакции без strict-отката,
  чтобы не потерять запись после уже выполненного Discord-действия.
  Исключение — `welcome-service.ts` (загрузка/удаление фона и часть сохранений
  статического роута `welcome`): там `commitGuildChange` вызывается напрямую.
- Бот читает настройки через `createGuildSettingsCache` / `createVersionedCache`
  (`src/lib/settings-cache.ts`). Кэши автоматически регистрируются в общем реестре:
  при `GuildDelete` и не-настроечных мутациях вызывайте `invalidateGuildCaches(guildId)`;
  отдельные `invalidate*`-списки по модулям не добавлять. TTL — только страховка.
- Новые настройки не должны заводить собственный TTL-кеш и собственный
  `PRAGMA data_version`: используйте общий механизм и добавьте секцию в реестр.

## Достижения и `/rank`

- Каталог серий и уровней — `src/lib/achievements/catalog.ts` (6 серий: сообщения, голос, уровень, события, одобренные апелляции, музыкальные треки). Прогресс считается отдельно по каждому серверу: сообщения/голос/уровень из `member_levels` (учитываются даже при выключенной системе уровней), события/апелляции/музыка — накопительные счётчики в `member_achievement_counters`. Счётчики пишутся всегда, чтобы достижения работали ретроспективно.
- `member_achievements` хранит открытые тиры `(guild_id,user_id,series_key,tier)` и `announced_at`. Максимальный тир серии навсегда открывает стиль карточки в `user_unlocked_cards` (глобально на аккаунт; очистка достижений сервера карточки не удаляет); все 6 серий на максимуме на одном сервере открывают `legend`.
- Настройки секции `achievements`: глобальное включение и `notify_enabled` + `notify_channel_id` (уведомления только в канал), аудит и `commitGuildChange`. Все 6 серий всегда активны при включённой системе; отдельных переключателей и таблицы override-ов нет. Без очков и ролей-наград.
- `src/lib/achievements/service.ts` — оценка прогресса/разблокировка (`evaluateAchievements`, `recordAchievementMetric`), DTO профиля и проверка открытых карточек. Хуки: `bot/levels` после `flushLevels`, `lib/events/store.ts` (вход/промоушен), `lib/appeals.ts` (approved), `bot/music` (`onTrackStart`).
- `src/bot/achievements/index.ts` — только фоновая очередь уведомлений (`runtime.timer("achievements:announce")`, батч 50, `announced_at`), без наград.
- `src/lib/rank/designs.ts` — декларативные дизайны карточек (базовые `classic`/`light`, за серии `chat`/`voice`/`crown`/`event`/`justice`/`neon`, `legend`); `lib/rank/service.ts` — данные ранга/уровня/достижений; `lib/rank/render.ts` — процедурный PNG-фон (включая полосу XP) + `welcome-render` для аватара и текста; аватары через общий `lib/discord-avatar.ts`.
- `/rank [user]` (`bot/rank/index.ts`) отправляет PNG-карточку; стиль берётся из `user_preferences.rank_card` (выбор в профиле на сайте, только из открытых стилей, fallback `classic`). Профиль показывает прогресс достижений по серверам и выбор стиля; очистка — cleanup-target `achievements`.
- `user_preferences.rank_card` и таблицы достижений добавлены в `001_init.sql` (новые установки; для существующей БД DDL применяется вручную).

## Схема БД

- `src/db/migrations/001_init.sql` — единственный baseline для свежих установок.
- В проекте одна рабочая БД (`data/bot.sqlite`), поэтому изменения схемы
  применяются к ней напрямую и сразу переносятся в `001_init.sql`.
- Новые файлы миграций не создаются. `001_init.sql` должен всегда описывать
  актуальную схему, чтобы новая установка стартовала с правильными таблицами.
- `_migrations` хранит только факт применения baseline; для существующей БД
  изменение схемы выполняется вручную/скриптом и не требует новой записи.
- Legacy-колонок и backfill-guards в `database.ts` нет: единственная рабочая БД
  синхронизирована с baseline напрямую.

## Bot runtime

- Обработчики событий регистрируются через `src/bot/runtime/registry.ts`:
  `on(client, event, tag, handler, { order })`, `onOnce(...)` и `onInteraction(...)`.
- `BotRuntime` держит одного слушателя на событие, сортирует обработчики по
  `order` и оборачивает каждый в `guard`.
- Жизненный цикл фич-модулей (`register`/`ready`/`guildDelete`/`stop`) и остановка
  бота — в `src/bot/lifecycle.ts`; новый фич-модуль добавляется записью в
  `BOT_MODULES` (логирование, интеракции, self-roles, метрики и модерация уже там).
  Порядок остановки повторяет порядок `BOT_MODULES`: сначала `runtime.stop()`, затем
  `stop`-хуки модулей, затем сброс буферов и `flushLogs()`.
- Не используйте `client.on` напрямую в модулях: только process-level
  `error`/`shardError`/`warn` в `src/bot/index.ts`.
- Интеракции регистрируются через `onInteraction(tag, handler)`; диспетчер
  получает обработчики динамически, поэтому регистрация после старта допустима,
  но `runtime.attach(client)` должен быть выполнен (`registerInteractions` — первый
  модуль в `BOT_MODULES`). Каждый обработчик сам фильтрует нужный `customId`.
- Глобальные интервалы регистрируются через `runtime.timer(name, ms, tag, handler)`:
  повторная регистрация заменяет старый таймер, `runtime.stopTimers()` очищает все
  при остановке. Так работают события, загрузки, уровни, метрики, heartbeat, automod,
  логи, музыка и очистка наказаний. Короткие `setTimeout` для debounce/batching
  (`logging`, `events`, `automod`, `tempchannels`, `music/panel-manager`) допустимы,
  если отменяются в `stop`-хуке соответствующего модуля. Собственные таймеры также
  есть у session-scoped задач плеера и process-wide инфраструктуры без доступа к
  боту (`db/message-cache.ts`, `lib/perf.ts`); они останавливаются из `lifecycle.ts`.
- AutoMod native-события требуют интентов `AutoModerationConfiguration` и
  `AutoModerationExecution` — они включены в `src/bot/index.ts`.
- Интеграции плеера с ботом (`onMusicChange`, `onTrackStart`, `humansInBotChannel`)
  задаются одним `configurePlayerHooks()`; восстановление стрима выбирает шаг через
  чистую `nextRecoveryAction()`.
- Наказания выполняются общей `punish()` из `src/bot/moderation/index.ts`
  (mark/clear bot action, Discord-действие, запись наказания, предложение апелляции).
- Хелперы интеракций — `replyEphemeral` и `parseCustomId` в `src/lib/errors.ts`.

## HTTP

- Чтение тела — `src/lib/http.ts`: `readJson`/`readJsonRecord`/`readFormDataJson`/
  `readFormDataOrThrow` и их `*OrThrow`-варианты (бросают `ApiError(400)`), с лимитами
  и защитой от chunked-обхода. `rejectOversized(request, limit)` бросает `ApiError`
  (411/400/413) до чтения multipart-тела.
- Каркас API-маршрутов — `src/lib/api-route.ts`: CSRF/Content-Type/размер тела
  (`guardMutation`), rate limit (`takeRateLimit`), `no-store` и преобразование
  `ApiError` в JSON (`routeHandler`). `guildRoute`/`adminRoute` в `guild-access.ts`
  добавляют к нему доступ и сессию.
- Роуты импортируют HTTP/JSON/ID хелперы напрямую из `#lib/http.ts`,
  `#lib/json.ts`, `#lib/ids.ts`; `guild-access` отвечает только за доступ.
- Бизнес-логика ресурсов живёт в сервисах (`lib/automod/service.ts`,
  `lib/automod/repository.ts`, `lib/events/service.ts`, `lib/embeds.ts`,
  `lib/roles.ts`, `lib/appeals.ts`, `lib/welcome-service.ts`,
  `lib/server-cleanup.ts`, `lib/admin.ts`, `lib/guild-stats.ts`,
  `lib/user-preferences.ts`, загрузчики ресурсов в `lib/guild-resources.ts`). Роут
  только читает запрос, вызывает сервис и сериализует результат; сервисы бросают
  `ApiError`, а не возвращают `Response`.
- `db/automod.ts` — только SQL и сырые строки; разбор/валидация правил — в
  `lib/automod/repository.ts`.
- `lib/guild-access.ts` отвечает за доступ и сессии; справочник участников Discord
  вынесен в `lib/discord-members.ts`, проверка токена бота — в `lib/discord-api.ts`.
- `lib/upload-http.ts` — HTTP-адаптер выдачи файлов (`serveUploadFile`); файловые
  операции без `Response` — в `lib/uploads.ts`. Пути проекта — в `lib/paths.ts`.

## Ошибки API

- `guildRoute` и `adminRoute` ловят исключения и возвращают JSON:
  `{ "error": "текст", "code": "bad_request" }`, `cache-control: no-store`.
- Ошибки домена бросаются как `ApiError(status, message, code?)` и сериализуются
  адаптером; `jsonError` используется только в адаптерах (`api-route.ts`,
  `guild-access.ts`, `settings-route.ts`). Проверка ресурсов — через
  `ensureResources(guildId, ...specs)`.
- Не отдавайте HTML-500 из API.

## Логи

- `LOG_LEVEL=debug|info|warn|error|silent`, по умолчанию `info`.
- Пользовательские сообщения в Discord — только через i18n (`src/lib/i18n.ts`); оба
  языка обязательны, fallback на русский в рантайме не используется. Логи —
  диагностические. Ошибки API/валидации и подписи аудита дашборда — на русском
  (интерфейс дашборда русскоязычный), это не discord-сообщения.

## UI

- Стили: `src/styles/base.css` (токены, темы, общие элементы), `dashboard.css`
  (дашборд и панели), `pages.css` (login/адаптив), `landing.css`. Порядок в
  `+layout.svelte` / `dashboard/+layout.svelte` менять нельзя без визуальной проверки.
- Простые настройки сохраняются глобальной панелью несохранённых изменений;
  отдельная пустая карточка с кнопкой «Сохранить» в панели не нужна.
- Опасные действия подтверждаются с явным `tone: "danger"`.
- Все поля формы должны иметь видимый label; для ошибок — `aria-invalid`/`aria-describedby`.

## Проверки

```bash
pnpm check # svelte-kit sync + svelte-check
pnpm test  # node --test
```
