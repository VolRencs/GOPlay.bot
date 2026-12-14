import { inTransaction } from "../db/database.ts";
import { stmt } from "../db/statements.ts";
import { logger } from "./logger.ts";

const REFRESH_INTERVAL_MS = 1_000;

let versions = new Map<string, number>();
let lastRefresh = 0;
let failures = 0;
// Guilds bumped in this process. The actual refresh happens on the next cache
// read, after the surrounding write transaction has committed or rolled back.
const pending = new Set<string>();

function refresh(force = false): void {
  const now = Date.now();
  if (!force && now - lastRefresh < REFRESH_INTERVAL_MS) return;
  lastRefresh = now;
  try {
    const next = new Map<string, number>();
    for (const row of stmt.settingsVersions.all()) next.set(row.guild_id, row.version);
    versions = next;
    failures = 0;
  } catch (error) {
    failures = logger.warnEvery(failures, 60, "[SETTINGS] Не удалось прочитать версии настроек", error);
  }
}

/** Guild-scoped settings generation, shared by both processes through SQLite. */
export function guildSettingsVersion(guildId: string): number {
  // Do not read versions while a transaction is open: a refresh there would
  // cache uncommitted rows and survive a rollback.
  if (inTransaction()) return versions.get(guildId) ?? 0;
  if (pending.delete(guildId)) refresh(true);
  else refresh();
  return versions.get(guildId) ?? 0;
}

/** Must run inside the same transaction as the settings write. */
export function bumpSettingsVersion(guildId: string): void {
  stmt.settingsVersionBump.run(guildId, Date.now());
  versions.delete(guildId);
  pending.add(guildId);
}
