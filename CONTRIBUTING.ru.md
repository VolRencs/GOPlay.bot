# Contributing to GOPlay.bot

**Язык: [English](CONTRIBUTING.md) | Русский**

Спасибо за интерес к проекту! Короткие правила, чтобы PR принимались быстро.

## Стек и команды

- Node ≥ 26.15.0, < 27, pnpm 12.31.0, ffmpeg с libopus. `ytrust 1.7.2` ставится как нативная зависимость pnpm.
- `pnpm i --frozen-lockfile` — установка.
- `cp .env.example .env` — заполнить `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`,
  `DISCORD_CLIENT_SECRET`, `BETTER_AUTH_URL` (`http://localhost:3000` локально),
  `BETTER_AUTH_SECRET` (`openssl rand -base64 32`).
- `pnpm dev` — запуск (бот + веб вместе, `http://localhost:3000`).
- `pnpm check` (`svelte-kit sync && svelte-check --tsconfig ./tsconfig.json`) и `pnpm test` (`node --test test/*.test.ts`) —
  обязательны перед каждым PR. CI выполняет то же самое плюс `pnpm test:coverage` и `pnpm build`.

## Как оформлять изменения

- Коммиты в стиле conventional commits: `feat:`, `fix:`, `docs:`, `refactor:`,
  `test:`, `chore:`. Один коммит — одна логическая правка.
- PR: что сделано, зачем, как проверено (`check`/`test` вывод). Шаблон подставится
  автоматически (`.github/PULL_REQUEST_TEMPLATE.md`).
- Не коммитьте: `.env`, `cookies.txt`, `*.pem`/`*.key`, `data/*.sqlite*`,
  `data/logs/`, `data/uploads/`, `.svelte-kit/`, `build/`, `*.tsbuildinfo`.

## Где что менять

- Slash-команды бота: `src/bot/commands.ts` (RU-описание +
  `description_localizations` для EN, включая описания опций).
- Тексты бота RU/EN: `src/lib/i18n.ts`.
  Новую строку добавляйте сразу в оба языка.
- Схема БД: в проекте одна база (`data/bot.sqlite`).
  `src/db/migrations/001_init.sql` — единственный baseline и всегда должен
  совпадать с живой схемой. Изменения применяйте напрямую к базе и в том же
  изменении переносите в `001_init.sql`. Новые файлы миграций не создаются.
  Таблицы better-auth трогать нельзя — ими управляет `scripts/migrate-auth.ts`.
- Настройки: сохраняйте через `settingsPutRoute` / `handleSettingsPut` либо
  `commitGuildChange` (`src/lib/dashboard-audit.ts`), чтобы запись, bump версии и
  аудит были в одной транзакции. Чтение в боте — только
  через `createGuildSettingsCache` из `src/lib/settings-cache.ts`; не добавляйте
  новый TTL/`data_version`-кеш. Подробности — `docs/architecture.md`.
- API дашборда: `src/routes/api/guilds/[guildId]/*/+server.ts`. Любая новая точка обязана
  идти через публичные обёртки из `src/lib/guild-access.ts` (`guildRoute`/`adminRoute`
  поверх `src/lib/api-route.ts`)
  и проверять все channel/role/message ID из запроса через
  `src/lib/guild-resources.ts` до сохранения или отправки.
  Писать в журнал через `src/lib/dashboard-audit.ts`, где это уместно.
- Панели дашборда: `src/components/dashboard/*.svelte`; общие типы и опции — в `src/contracts/*`, состояние — в `state.svelte.ts`.
- Поля и лимиты embed: `src/contracts/embeds.ts`; композеры сообщений и событий используют общую модель.
- Музыка (`src/lib/player/`): резолвер не выходит за allowlist YouTube-доменов;
  новые источники — только с аналогичными ограничениями (см. SSRF-комментарии).

## Тесты

- Юнит-тесты: `test/*.test.ts`, раннер `node --test`.
- Новую чистую логику (парсинг, детекторы, очереди) покрывайте тестом в том же стиле.
- Что не покрыто тестами, проверяйте вручную: бот на тестовом сервере Discord
  + дашборд в браузере.

## Релизы и прод

- `pnpm build && pnpm start`; пример nginx — `deploy/nginx-ip-https.conf`.
- Бекап перед изменениями схемы: скопировать `data/bot.sqlite`.
