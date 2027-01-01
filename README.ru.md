# GOPlay.bot

**Язык: [English](README.md) | Русский**

[![CI](https://github.com/VolRencs/GOPlay.bot/actions/workflows/ci.yml/badge.svg)](https://github.com/VolRencs/GOPlay.bot/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%3E%3D26.15.1%20%3C27-green)
![pnpm](https://img.shields.io/badge/pnpm-12.31.0-orange)
![License](https://img.shields.io/badge/license-GPL--3.0--only-blue)

Discord-бот и веб-панель управления сервером в одном репозитории, но в двух
процессах (SvelteKit + бот) с одной SQLite-базой. Стек
(версии в `package.json`, зафиксированы в `pnpm-lock.yaml`): Node **≥ 26.15.1, < 27**,
pnpm **12.31.0**, Svelte **5.64**, SvelteKit **3.7**, TypeScript **7.1.2**,
нативное снятие типов TypeScript в Node и `node:sqlite` (без отдельного драйвера БД).

Браузерный baseline веб-панели: только актуальные Chrome/Edge, Firefox и Safari
с включённым JavaScript. Интерфейс использует нативные `popover`, `<dialog>`,
CSS Anchor Positioning, container queries и `color-mix()` без полифилов и
fallback-ов; старые браузеры и устройства без JavaScript не поддерживаются.

> Полная английская версия: [README.md](README.md).

## Возможности

**Бот (slash-команды, RU + EN-локализация):**
- Инфо: `play`, `stop`, `ping`, `help`, `user`, `server`, `avatar`, `lvl`, `top`, `rank`.
- Модерация: `ban`, `kick`, `timeout` / `untimeout`, `warn` / `warnings` / `clearwarn`,
  `purge`, `slowmode`, `lock` / `unlock` (команды модерации — только для администраторов).

**Модули (настраиваются из дашборда, вкладки `/dashboard/[guildId]`):**
| Вкладка | Что умеет |
|---|---|
| Статистика | Участники/онлайн, сообщения, приток, активность |
| Приветствие | Текст + картинка для новых участников и прощание (шаблоны `{user}`, `{server}`, `{count}`…; рендер через нативный пакет `welcome-render`) |
| Автомодерация | Discord AutoMod (пресеты, свои слова, спам, упоминания, профиль) + фильтры бота: флуд, ссылки/инвайты, caps, emoji, вложения и требования к каналам; исключения, trap-канал, эскалация |
| Роли | Самовыдача через кнопки, селекты и реакции |
| Уровни | XP за сообщения и время в голосе, анти-фарм (кулдаун, мин. длина, 2+ участника в голосе), роли-награды за уровни, уведомления в канал или ЛС; команды `/lvl` и `/top` |
| Достижения | Серии достижений на каждом сервере (чат, голос, уровни, события, апелляции, музыка), уведомления в канал, навсегда открываемые за максимум серии стили карточек; карточка `/rank [участник]` через `welcome-render` |
| Embeds | Конструктор embed-сообщений, медиа-вложения, шаблоны |
| Музыка | YouTube в голосовом канале: нативный `ytrust 1.7.2 → ffmpeg (libopus) → voice`; очередь до 50 треков, плейлисты до 100, лимит длины 2 ч |
| События | Создание ивентов, участники, напоминания |
| Логи | Модлог: входы/выходы, редактирование/удаление сообщений, каналы, баны и т.д. |
| Временные каналы | Приватные голосовые по заходу в хаб-канал |
| Апелляции | Оспаривание наказаний через DM с кнопками |
| Журнал изменений | Кто и что менял в дашборде |
| Настройки | Язык бота (RU/EN) и параметры сервера |

Плюс: раздел администрирования владельца в центре управления (`/dashboard?section=admin`), вход через Discord (`better-auth`),
SQLite-хранилище (`node:sqlite`, WAL), i18n бота RU/EN, тесты `node --test`.

## Скриншоты

![Лендинг](assets/landing.avif)
![Список серверов](assets/dashboard.avif)
![Настройки сервера](assets/guild-settings.avif)

## Быстрый старт (локально)

Требования: **Linux x64 (glibc 2.35+)**, **Node ≥ 26.15.1, < 27**, **pnpm 12.31.0**,
**ffmpeg с libopus**. Нативный модуль `ytrust 1.7.2` устанавливается через `pnpm`.

```bash
# 1. Системные зависимости (Debian/Ubuntu)
sudo apt install ffmpeg
ffmpeg -encoders | grep opus        # должен найти libopus

# 2. Зависимости проекта
pnpm i --frozen-lockfile

# 3. Конфигурация
cp .env.example .env
# заполните .env (подробности — в шапке .env.example):
# DISCORD_TOKEN / DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET,
# BETTER_AUTH_URL (http://localhost:3000 уже указан в .env.example),
# BETTER_AUTH_SECRET (сгенерировать: openssl rand -base64 32),
# ADMIN_DISCORD_IDS (ваш Discord ID, иначе раздел администрирования отвечает 403)

# 4. Discord Developer Portal (https://discord.com/developers/applications):
# - Bot → Reset Token → включите intents Server Members и Message Content
# - OAuth2 → Redirects → http://localhost:3000/api/auth/callback/discord

# 5. Запуск (бот + веб вместе, лог — data/logs/bot.log)
pnpm dev
# открыть http://localhost:3000
```

Проверка перед коммитом:

```bash
pnpm check   # svelte-kit sync && svelte-check
pnpm test    # node --test test/*.test.ts
```

## Переменные окружения

| Переменная | Обязательность | Назначение |
|---|---|---|
| `DISCORD_TOKEN` | обязательна | Токен бота; без него процесс падает (`DISCORD_TOKEN is required`) |
| `DISCORD_CLIENT_ID` | обязательна | OAuth + invite-ссылка на лендинге |
| `DISCORD_CLIENT_SECRET` | обязательна | OAuth через Discord |
| `DATABASE_PATH` | опционально | Путь к SQLite, по умолчанию `data/bot.sqlite` |
| `HOST` / `PORT` | опционально | Адрес и порт веб-сервера, по умолчанию `127.0.0.1:3000` |
| `PROTOCOL_HEADER` / `BODY_SIZE_LIMIT` | опционально | Заголовок протокола прокси и лимит тела, по умолчанию `x-forwarded-proto` и `34M` |
| `BETTER_AUTH_URL` | обязательна | Канонический URL (локально `http://localhost:3000`, в проде `https://…`) |
| `BETTER_AUTH_SECRET` | обязательна | Секрет сессий; генерация: `openssl rand -base64 32` |
| `LOG_LEVEL` | опционально | `debug` / `info` / `warn` / `error` / `silent`, по умолчанию `info` |
| `DEBUG` | опционально | `1` включает debug-логи, если `LOG_LEVEL` не задан |
| `NO_COLOR` | опционально | любое значение отключает ANSI-цвета в логах |
| `DASHBOARD_ALLOWED_DISCORD_IDS` | опционально | Allowlist дашборда (пусто = любой управляющий сервером) |
| `ADMIN_DISCORD_IDS` | нужна для раздела администрирования | ID владельцев через запятую, иначе 403 всем |
| `FFMPEG_PATH` | опционально | Путь к `ffmpeg` (по умолчанию из PATH) |
| `YTRUST_COOKIES` | рекомендуется | Путь к Netscape `cookies.txt`; на большинстве хостов без них не работает bot-check/возрастные видео |
| `YTRUST_COOKIES_FROM_BROWSER` | альтернатива | Загрузить cookies из профиля браузера, напр. `firefox` |
| `YTRUST_PROXY` | опционально | Прокси для запросов к YouTube, напр. `socks5://127.0.0.1:1080` |
| `YTRUST_TIMEOUT` | опционально | HTTP-таймаут в секундах, по умолчанию `15` |
| `YTRUST_SOLVER_THREADS` | опционально | Максимум потоков solver'а, `1`–`4` (по умолчанию — по числу CPU) |
| `YTRUST_NO_PLAYER_CACHE` | опционально | `1` отключает дисковый кэш подготовленного player JS (`ytrust`) |
| `YTRUST_PLAYER_CACHE_DIR` | опционально | Каталог для дискового кэша player JS (по умолчанию `ytrust/player-cache` в системном кэше) |

Никогда не коммитьте `.env`, `cookies.txt`, `*.pem` / `*.key`.
Подробные инструкции — в шапке [`.env.example`](.env.example).

## Скрипты

| Команда | Что делает |
|---|---|
| `pnpm dev` | `migrate:auth` + `vite dev` и бот (`src/bot/index.ts`) через `scripts/run-both.ts`, лог в `data/logs/bot.log` |
| `pnpm build` | `vite build` (SvelteKit + adapter-node) |
| `pnpm start` | `migrate:auth` + `node scripts/run-both.ts start` (`build/index.js` и бот), лог в `data/logs/bot.log` |
| `pnpm migrate:auth` | Синхронизация таблиц better-auth в той же SQLite |
| `pnpm logs:rotate` | Переносит `data/logs/bot.log` в архив с меткой времени при превышении 5 МБ и хранит 7 дней |
| `pnpm test` | `node --test test/*.test.ts` |
| `pnpm test:coverage` | Тот же набор с `--experimental-test-coverage` и порогами (используется в CI) |
| `pnpm check` | `svelte-kit sync` + `svelte-check --tsconfig ./tsconfig.json` |

## Структура проекта

```
src/routes/           SvelteKit: лендинг, /login, /dashboard (центр управления),
                      API (/api/guilds, /api/admin, /api/auth) и раздача загрузок
                      (/uploads/...) в +server.ts
src/styles/           base.css, dashboard.css, pages.css, landing.css
src/bot/              Точка входа бота (index.ts), runtime/registry.ts (события/интеракции/таймеры)
                      и модули: commands, moderation, automod, appeals, logging,
                      tempchannels, music, events, levels, achievements, rank, welcome, self-roles,
                      interactions, metrics, heartbeat, lifecycle
src/db/               database.ts (node:sqlite, WAL), statements.ts + migrations/001_init.sql
src/settings/         Единый реестр настроек: секции, состояния, view и кэши
src/lib/              Общая логика: auth, guild-access, settings-route/cache, automod, welcome,
                      colors/format, appeals, levels, achievements, rank, events, uploads,
                      player/* (ytrust/ffmpeg стек), i18n.ts
src/components/       Svelte: общие компоненты, dashboard/* (оболочка и панели), dashboard/ui/* (примитивы)
scripts/              migrate-auth.ts, run-both.ts (запуск бота и веба)
docs/                 architecture.md, design-system.md
deploy/               nginx-ip-https.conf (пример reverse-proxy)
test/                 *.test.ts (node --test)
data/                 SQLite, логи, загрузки (не в git, кроме .gitkeep)
assets/               скриншоты для README
static/               bot-logo.avif, bot-avatar.avif, mascot.avif, icon.png, apple-icon.png, fonts/
```

## Продакшн

```bash
pnpm i --frozen-lockfile
pnpm build
pnpm start
```

- В Discord Portal добавьте прод-redirect `https://ВАШ_ДОМЕН/api/auth/callback/discord`.
- SvelteKit-сервер держите только на `127.0.0.1:3000`, наружу — nginx
  (пример: [`deploy/nginx-ip-https.conf`](deploy/nginx-ip-https.conf),
  `client_max_body_size 34m`).
- Бекапьте `data/bot.sqlite` (и `-wal`/`-shm` рядом при работе).
- Ротация `data/logs/bot.log` — автоматически при старте (`pnpm logs:rotate`).

## FAQ

- **`Sign in to confirm you're not a bot` при `/play`** — ограничение YouTube.
  Укажите cookies: `YTRUST_COOKIES=/path/to/cookies.txt`
  (файл держать вне git).
- **`missingMusicBackend`** — не удалось загрузить нативный аддон `ytrust`.
  Выполните `pnpm i`, проверьте версию командой
  `node -e "import('ytrust').then(m => console.log(m.version()))"`
  и убедитесь, что хостинг — Linux x64 с glibc 2.35+.
- **`missingFfmpeg` / `missingOpus`** — установите ffmpeg с libopus,
  либо укажите `FFMPEG_PATH` явно.
- **Раздел администрирования отвечает 403** — заполните `ADMIN_DISCORD_IDS` своим Discord ID
  (режим разработчика → копировать ID).
- **Самовыдача ролей не работает** — роль бота должна быть выше выдаваемых
  в иерархии сервера (бот пишет предупреждение в лог).

## Участие и безопасность

- Как контрибьютить: [`CONTRIBUTING.ru.md`](CONTRIBUTING.ru.md) ([English](CONTRIBUTING.md)).
- Куда сообщать об уязвимостях и утечках токенов: [`SECURITY.ru.md`](SECURITY.ru.md) ([English](SECURITY.md)).

## Лицензия и атрибуция

Проект под лицензией **GPL-3.0-only** — см. [`LICENSE`](LICENSE).
Copyright (C) 2026 VolRen.

- Шрифты в `static/fonts/` — Onest 2.001 и Geist Mono под SIL Open Font License.
- `static/bot-logo.avif`, `static/icon.png` — собственные ассеты проекта.
- `ytrust` (резолвер YouTube) — GPL-3.0.
