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
src/styles/      CSS-токены и тематические стили
scripts/         миграция auth и запуск веба + бота
test/            node:test тесты
```

Правила импорта:

- `contracts` не импортирует `db`, `bot`, `app`.
- UI-компоненты и `*.svelte.ts` не импортируют `node:*`, `db`, `bot`.
- `bot` не импортирует `svelte`, `@sveltejs/kit`, `$app/*`.
- `web`-маршруты не импортируют `bot/*`.

## Настройки

- Одна секция = одно определение в `src/settings/definitions/<key>.ts`:
  `load`, `parse`, `validate`, `view`, `save`, аудит-секция и префикс.
- Роуты используют только `settingsGetRoute(section)` и `settingsPutRoute(section)`.
  Логика секции не должна жить в `src/routes/api/**`.
- Реестр `src/settings/index.ts` (`SETTINGS_SECTIONS`) проверяется тестом:
  ключи обязаны совпадать с `SETTINGS_ENDPOINTS` из `#contracts/dashboard.ts`.
- Все настройки сохраняются через `settingsPutRoute` (`src/lib/settings-route.ts`):
  транзакция, keyed-lock, дифф, аудит и `bumpSettingsVersion`.
- Кастомные маршруты (automod, roles, welcome-upload, cleanup) обязаны вызывать
  `bumpSettingsVersion(guildId)` в той же транзакции, что и запись.
- Бот читает настройки через `createGuildSettingsCache` / `createVersionedCache`
  (`src/lib/settings-cache.ts`). Кеш инвалидируется по поколению гильдии
  (`guild_settings_version`), TTL — только страховка.
- Новые настройки не должны заводить собственный TTL-кеш и собственный
  `PRAGMA data_version`: используйте общий механизм и добавьте секцию в реестр.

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

- Обработчики событий регистрируются через `src/bot/events.ts`:
  `on(client, event, tag, handler, { order })` и `onOnce(...)`.
- `src/bot/runtime/registry.ts` держит одного слушателя на событие, сортирует
  обработчики по `order` и оборачивает каждый в `guard`.
- Не используйте `client.on` напрямую в модулях: только process-level
  `error`/`shardError`/`warn` в `src/bot/index.ts`.
- Интеракции регистрируются через `onInteraction(tag, handler)`; диспетчер
  получает обработчики динамически, поэтому регистрация после старта допустима.
- Глобальные интервалы регистрируются через `runtime.timer(name, ms, tag, handler)`:
  повторная регистрация заменяет старый таймер, `runtime.stopTimers()` очищает все
  при остановке. Модули с явным `stop*()` могут владеть своим интервалом
  (levels/events/heartbeat/metrics); новые `setInterval` без владельца не добавлять.

## HTTP

- Чтение тела — `src/lib/http.ts`: `readJson`, `readJsonRecord`,
  `readFormDataJson` с лимитами и защитой от chunked-обхода.
- Роуты импортируют HTTP/JSON/ID хелперы напрямую из `#lib/http.ts`,
  `#lib/json.ts`, `#lib/ids.ts`; `guild-access` отвечает только за доступ.

## Ошибки API

- `guildRoute` и `adminRoute` ловят исключения и возвращают JSON:
  `{ "error": "текст", "code": "bad_request" }`, `cache-control: no-store`.
- Ошибки домена возвращаются через `jsonError(message, status, code?)`.
- Не отдавайте HTML-500 из API.

## Логи

- `LOG_LEVEL=debug|info|warn|error|silent`, по умолчанию `info`.
- `LOG_LEVEL` имеет приоритет; `DEBUG=1` включает debug, только если `LOG_LEVEL` не задан. `NO_COLOR=1` отключает ANSI.
- Пользовательские сообщения — только через i18n; логи — диагностические.

## UI

- Общие токены: `src/styles/tokens.css`.
- Простые настройки сохраняются глобальной панелью несохранённых изменений;
  отдельная пустая карточка с кнопкой «Сохранить» в панели не нужна.
- Опасные действия подтверждаются с явным `tone: "danger"`.
- Все поля формы должны иметь видимый label; для ошибок — `aria-invalid`/`aria-describedby`.

## Проверки

```bash
pnpm check # svelte-kit sync + svelte-check
pnpm test  # node --test
```
