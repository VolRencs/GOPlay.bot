# Security Policy

**Язык: [English](SECURITY.md) | Русский**

## Поддерживаемые версии

Проект развивается на ветке `Dev`. Исправления безопасности вносятся в актуальный
код; отдельных LTS-релизов пока нет.

## Как сообщить об уязвимости

- **Не создавайте публичный issue** для уязвимостей (особенно утечек токенов,
  обхода доступа к `/api/guilds/*` или разделу администрирования (`/dashboard?section=admin`), SSRF в музыкальном резолвере,
  чтения чужих загрузок через `/uploads/...`).
- Напишите владельцу репозитория через приватный канал:
  **GitHub → VolRencs → Security Advisories** (Private vulnerability reporting)
  для репозитория `GOPlay.bot`. Опишите: что, где (`файл:строка`), как
  воспроизвести, возможный ущерб.
- Ответ — в течение 7 дней; фикс и раскрытие — по согласованию с репортером.

## Что уже предусмотрено в коде

- Все API-роуты дашборда идут через публичные обёртки (`guildRoute`/`adminRoute`
  из `src/lib/guild-access.ts`, настройки — через `settingsPutRoute` из
  `src/lib/settings-route.ts`): доступ только у управляющих сервером, админка —
  только `ADMIN_DISCORD_IDS`. Каждый channel/role/message ID из запроса дашборда
  проверяется на принадлежность guild из URL в `src/lib/guild-resources.ts`.
- Загрузки изолированы по `guildId`; фоны приветствия доступны только тем,
  кто управляет этим сервером. Имена файлов санитизируются (`src/lib/uploads.ts`),
  есть лимиты тела запроса на маршрутах + `client_max_body_size 34m` в nginx.
- Музыкальный резолвер ограничен allowlist YouTube-доменов.
- OAuth access/refresh-токены шифруются в SQLite средствами better-auth (`encryptOAuthTokens`).
- При удалении бота с сервера данные сохраняются; стереть их можно явно
  через раздел администрирования (`/dashboard?section=admin`) (`wipeGuildData` + `deleteGuildFiles`).

## Гигиена секретов

- Никогда не коммитьте `.env`, `cookies.txt` (для `YTRUST_COOKIES`),
  `*.pem` / `*.key`, `data/*.sqlite*`.
- Утёк `DISCORD_TOKEN` → срочно Reset Token в Discord Developer Portal → Bot.
- Утёк `DISCORD_CLIENT_SECRET` → OAuth2 → Reset Secret + обновить redirect URLs.
- Утёк `BETTER_AUTH_SECRET` → сгенерировать новый (`openssl rand -base64 32`),
  все сессии инвалидируются, а сохранённые OAuth-токены потребуют повторного входа.
