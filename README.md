# GOPlay.bot

**Language: English | [Русский](README.ru.md)**

[![CI](https://github.com/VolRencs/GOPlay.bot/actions/workflows/ci.yml/badge.svg)](https://github.com/VolRencs/GOPlay.bot/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%3E%3D26.15.1%20%3C27-green)
![pnpm](https://img.shields.io/badge/pnpm-12.31.0-orange)
![License](https://img.shields.io/badge/license-GPL--3.0--only-blue)

Discord bot and server-management web dashboard in a single repository, run as
two processes (SvelteKit + bot) sharing one SQLite database. Stack
(versions in `package.json`, locked in `pnpm-lock.yaml`): Node **≥ 26.15.1, < 27**,
pnpm **12.31.0**, Svelte **5.64**, SvelteKit **3.7**, TypeScript **7.1.2**,
Node's native TypeScript type stripping and
`node:sqlite` (no separate DB driver).

Web dashboard browser baseline: only current Chrome/Edge, Firefox and Safari
are supported, with JavaScript enabled. The UI relies on native `popover`,
`<dialog>`, CSS Anchor Positioning, container queries and `color-mix()`
without polyfills or fallbacks; older browsers and devices without JavaScript
are not supported.

## Features

**Bot (slash commands, RU + EN localization):**
- Info: `play`, `stop`, `ping`, `help`, `user`, `server`, `avatar`, `lvl`, `top`, `rank`.
- Moderation: `ban`, `kick`, `timeout` / `untimeout`, `warn` / `warnings` / `clearwarn`,
  `purge`, `slowmode`, `lock` / `unlock` (moderation commands are administrator-only).

**Modules (configured from the dashboard, `/dashboard/[guildId]` tabs):**
| Tab | What it does |
|---|---|
| Stats | Members/online, messages, joins, activity |
| Welcome | Text + image for new members and farewells (templates like `{user}`, `{server}`, `{count}`…; rendered via the native `welcome-render` package) |
| Automod | Discord AutoMod (presets, custom words, spam, mentions, profile) + bot filters: flooding, links/invites, caps, emoji, attachments and channel requirements; exceptions, trap channel, escalation |
| Roles | Self-assignable roles via buttons, selects and reactions |
| Levels | XP for messages and voice time, anti-farm rules (cooldown, min length, 2+ members in voice), level reward roles, notifications to a channel or DMs; `/lvl` and `/top` commands |
| Achievements | Per-server achievement series (chat, voice, levels, events, appeals, music), notifications to a channel, permanent card styles unlocked at max tier; `/rank [user]` card rendered with `welcome-render` |
| Embeds | Embed message builder, media attachments, templates |
| Music | YouTube in a voice channel: native `ytrust 1.7.2 → ffmpeg (libopus) → voice`; queue up to 50 tracks, playlists up to 100, 2 h length limit |
| Events | Event creation, participants, reminders |
| Logs | Modlog: joins/leaves, message edits/deletes, channels, bans, etc. |
| Temp channels | Private voice channels on joining a hub channel |
| Appeals | Punishment appeals via DM with buttons |
| Audit log | Who changed what in the dashboard |
| Settings | Bot language (RU/EN) and server parameters |

Plus: owner administration section in the dashboard (`/dashboard?section=admin`), Discord login (`better-auth`),
SQLite storage (`node:sqlite`, WAL), RU/EN bot i18n, `node --test` tests.

## Screenshots

![Landing](assets/landing.avif)
![Server list](assets/dashboard.avif)
![Server settings](assets/guild-settings.avif)

## Quickstart (local)

Requirements: **Linux x64 (glibc 2.35+)**, **Node ≥ 26.15.1, < 27**, **pnpm 12.31.0**,
**ffmpeg with libopus**. The native `ytrust 1.7.2` module is installed by `pnpm`.

```bash
# 1. System dependencies (Debian/Ubuntu)
sudo apt install ffmpeg
ffmpeg -encoders | grep opus        # must find libopus

# 2. Project dependencies
pnpm i --frozen-lockfile

# 3. Configuration
cp .env.example .env
# fill in .env (details in the .env.example header):
# DISCORD_TOKEN / DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET,
# BETTER_AUTH_URL (http://localhost:3000 is already set in .env.example),
# BETTER_AUTH_SECRET (generate: openssl rand -base64 32),
# ADMIN_DISCORD_IDS (your Discord ID, otherwise the admin section returns 403)

# 4. Discord Developer Portal (https://discord.com/developers/applications):
# - Bot → Reset Token → enable the Server Members and Message Content intents
# - OAuth2 → Redirects → http://localhost:3000/api/auth/callback/discord

# 5. Run (bot + web together, log at data/logs/bot.log)
pnpm dev
# open http://localhost:3000
```

Pre-commit checks:

```bash
pnpm check   # svelte-kit sync && svelte-check
pnpm test    # node --test test/*.test.ts
```

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DISCORD_TOKEN` | required | Bot token; without it the bot process exits (`DISCORD_TOKEN is required`) |
| `DISCORD_CLIENT_ID` | required | OAuth + invite link on the landing page |
| `DISCORD_CLIENT_SECRET` | required | OAuth via Discord |
| `DATABASE_PATH` | optional | SQLite path, default `data/bot.sqlite` |
| `HOST` / `PORT` | optional | Web bind address/port, default `127.0.0.1:3000` |
| `PROTOCOL_HEADER` / `BODY_SIZE_LIMIT` | optional | Proxy protocol header and body limit, defaults `x-forwarded-proto` and `34M` |
| `BETTER_AUTH_URL` | required | Canonical URL (local `http://localhost:3000`, production `https://…`) |
| `BETTER_AUTH_SECRET` | required | Session secret; generate with `openssl rand -base64 32` |
| `LOG_LEVEL` | optional | `debug` / `info` / `warn` / `error` / `silent`, default `info` |
| `DEBUG` | optional | `1` enables debug logs when `LOG_LEVEL` is unset |
| `NO_COLOR` | optional | any value disables ANSI colors in logs |
| `DASHBOARD_ALLOWED_DISCORD_IDS` | optional | Dashboard allowlist (empty = anyone managing the server) |
| `ADMIN_DISCORD_IDS` | needed for the admin section | Owner IDs, comma-separated, otherwise 403 for everyone |
| `FFMPEG_PATH` | optional | Path to `ffmpeg` (defaults to PATH lookup) |
| `YTRUST_COOKIES` | recommended | Path to a Netscape `cookies.txt`; required on most hosts for bot-check/age-restricted videos |
| `YTRUST_COOKIES_FROM_BROWSER` | alternative | Load cookies from a browser profile, e.g. `firefox` |
| `YTRUST_PROXY` | optional | Proxy for YouTube requests, e.g. `socks5://127.0.0.1:1080` |
| `YTRUST_TIMEOUT` | optional | HTTP timeout in seconds, default `15` |
| `YTRUST_SOLVER_THREADS` | optional | Max challenge-solver workers, `1`–`4` (default: CPU count) |
| `YTRUST_NO_PLAYER_CACHE` | optional | `1` disables the persistent `ytrust` player-JS disk cache |
| `YTRUST_PLAYER_CACHE_DIR` | optional | Directory for the player-JS cache (default platform cache dir `ytrust/player-cache`) |

Never commit `.env`, `cookies.txt`, `*.pem` / `*.key`.
Detailed instructions are in the [`.env.example`](.env.example) header.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | `migrate:auth` + `vite dev` and the bot (`src/bot/index.ts`) via `scripts/run-both.ts`, log at `data/logs/bot.log` |
| `pnpm build` | `vite build` (SvelteKit + adapter-node) |
| `pnpm start` | `migrate:auth` + `node scripts/run-both.ts start` (`build/index.js` and the bot), log at `data/logs/bot.log` |
| `pnpm migrate:auth` | better-auth table schema sync in the same SQLite |
| `pnpm logs:rotate` | moves `data/logs/bot.log` to a timestamped archive when it exceeds 5 MB and keeps 7 days |
| `pnpm test` | `node --test test/*.test.ts` |
| `pnpm test:coverage` | same suite with `--experimental-test-coverage` and thresholds (used by CI) |
| `pnpm check` | `svelte-kit sync` + `svelte-check --tsconfig ./tsconfig.json` |

## Project structure

```
src/routes/           SvelteKit: landing, /login, /dashboard (center hub),
                      API (/api/guilds, /api/admin, /api/auth) and upload serving
                      (/uploads/...) in +server.ts
src/styles/           base.css, dashboard.css, pages.css, landing.css
src/bot/              Bot entry point (index.ts), runtime/registry.ts (events/interactions/timers)
                      and modules: commands, moderation, automod, appeals, logging,
                      tempchannels, music, events, levels, achievements, rank, welcome, self-roles,
                      interactions, metrics, heartbeat, lifecycle
src/db/               database.ts (node:sqlite, WAL), statements.ts + migrations/001_init.sql
src/settings/         Single settings registry: sections, state, views and caches
src/lib/              Shared logic: auth, guild-access, settings-route/cache, automod, welcome,
                      colors/format, appeals, levels, achievements, rank, events, uploads,
                      player/* (ytrust/ffmpeg stack), i18n.ts
src/components/       Svelte: shared components, dashboard/* (shell and panels), dashboard/ui/* (primitives)
scripts/              migrate-auth.ts, run-both.ts (bot + web runner)
docs/                 architecture.md, design-system.md
deploy/               nginx-ip-https.conf (reverse-proxy example)
test/                 *.test.ts (node --test)
data/                 SQLite, logs, uploads (not in git, except .gitkeep)
assets/               README screenshots
static/               bot-logo.avif, bot-avatar.avif, mascot.avif, icon.png, apple-icon.png, fonts/
```

## Production

```bash
pnpm i --frozen-lockfile
pnpm build
pnpm start
```

- In the Discord Portal, add the prod redirect `https://YOUR_DOMAIN/api/auth/callback/discord`.
- Keep the SvelteKit server bound only to `127.0.0.1:3000`, expose via nginx
  (example: [`deploy/nginx-ip-https.conf`](deploy/nginx-ip-https.conf),
  `client_max_body_size 34m`).
- Back up `data/bot.sqlite` (plus `-wal`/`-shm` alongside while running).
- `data/logs/bot.log` rotation happens automatically on start via `pnpm logs:rotate`.

## FAQ

- **`Sign in to confirm you're not a bot` on `/play`** — a YouTube restriction.
  Provide cookies: `YTRUST_COOKIES=/path/to/cookies.txt`
  (keep the file out of git).
- **`missingMusicBackend`** — the native `ytrust` addon could not load.
  Run `pnpm i`, check the version with
  `node -e "import('ytrust').then(m => console.log(m.version()))"`,
  and make sure the host is Linux x64 with glibc 2.35+.
- **`missingFfmpeg` / `missingOpus`** — install ffmpeg with libopus,
  or set `FFMPEG_PATH` explicitly.
- **Admin section returns 403** — fill in `ADMIN_DISCORD_IDS` with your Discord ID
  (Developer Mode → Copy User ID).
- **Self-assignable roles don't work** — the bot's role must be above the grantable
  roles in the server hierarchy (the bot logs a warning).

## Contributing and security

- How to contribute: [`CONTRIBUTING.md`](CONTRIBUTING.md) ([Русский](CONTRIBUTING.ru.md)).
- Where to report vulnerabilities and leaked tokens: [`SECURITY.md`](SECURITY.md) ([Русский](SECURITY.ru.md)).

## License and attribution

Licensed under **GPL-3.0-only** — see [`LICENSE`](LICENSE).
Copyright (C) 2026 VolRen.

- Fonts in `static/fonts/` — Onest 2.001 and Geist Mono, both under the SIL Open Font License.
- `static/bot-logo.avif`, `static/icon.png` — original project assets.
- `ytrust` (YouTube resolver) — GPL-3.0.
