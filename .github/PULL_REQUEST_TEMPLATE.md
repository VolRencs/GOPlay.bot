## What was done

<!-- Briefly: what task, what changed -->

## Why

<!-- Why this is needed -->

## How it was verified

- [ ] `pnpm check` (svelte-kit sync && svelte-check)
- [ ] `pnpm test` (node --test)
- [ ] Manual check: <!-- bot on a test server / dashboard in the browser -->

## Checklist

- [ ] Bot strings added in both RU and EN (`src/lib/i18n/`)
- [ ] DB schema change applied to the live database and mirrored in `src/db/migrations/001_init.sql` (no new migration files; better-auth tables untouched)
- [ ] New API routes go through the checks in `src/lib/guild-access.ts`
- [ ] No `.env`, `cookies.txt`, `*.sqlite*`, logs, or `data/uploads/*` committed
