# Security Policy

**Language: English | [Русский](SECURITY.ru.md)**

## Supported versions

The project is developed on the `Dev` branch. Security fixes go into the current
code; there are no separate LTS releases yet.

## How to report a vulnerability

- **Do not open a public issue** for vulnerabilities (especially token leaks,
  access bypasses for `/api/guilds/*` or the admin section (`/dashboard?section=admin`), SSRF in the music resolver,
  or reading other guilds' uploads via `/uploads/...`).
- Contact the repository owner through a private channel:
  **GitHub → VolRencs → Security Advisories** (Private vulnerability reporting)
  for the `GOPlay.bot` repository. Describe: what, where (`file:line`), how to
  reproduce, potential impact.
- Response within 7 days; fix and disclosure timeline agreed with the reporter.

## What is already in place

- All dashboard API routes go through the public wrappers (`guildRoute`/`adminRoute`
  from `src/lib/guild-access.ts`, settings via `settingsPutRoute` from
  `src/lib/settings-route.ts`): only server managers get access, admin panel only
  for `ADMIN_DISCORD_IDS`. Every channel, role and message ID from a dashboard
  request is checked against the URL's guild in `src/lib/guild-resources.ts`.
- Dashboard uploads are isolated per `guildId`; welcome backgrounds are served only
  to users who can manage that guild. Filenames are sanitized (`src/lib/uploads.ts`),
  with per-route request body limits + `client_max_body_size 34m` in nginx.
- The music resolver is restricted to the YouTube domain allowlist.
- OAuth access/refresh tokens are encrypted at rest in SQLite via better-auth (`encryptOAuthTokens`).
- When the bot is removed from a server, its data is kept; an admin can wipe it
  explicitly with `wipeGuildData` + `deleteGuildFiles` from the admin section (`/dashboard?section=admin`).

## Secret hygiene

- Never commit `.env`, `cookies.txt` (for `YTRUST_COOKIES`),
  `*.pem` / `*.key`, `data/*.sqlite*`.
- Leaked `DISCORD_TOKEN` → urgent Reset Token in Discord Developer Portal → Bot.
- Leaked `DISCORD_CLIENT_SECRET` → OAuth2 → Reset Secret + update redirect URLs.
- Leaked `BETTER_AUTH_SECRET` → generate a new one (`openssl rand -base64 32`),
  all sessions are invalidated and stored OAuth tokens require a new login.
