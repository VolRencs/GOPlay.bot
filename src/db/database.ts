import { DatabaseSync } from "node:sqlite";
import { chmodSync, readdirSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const moduleDir = import.meta.dirname ?? dirname(fileURLToPath(import.meta.url));
const projectRoot = join(moduleDir, "../..");
const configuredPath = process.env.DATABASE_PATH ?? "data/bot.sqlite";
const path = isAbsolute(configuredPath) ? configuredPath : join(projectRoot, configuredPath);
mkdirSync(dirname(path), { recursive: true });
// WAL lets dashboard reads run while the bot writes.
export const db = new DatabaseSync(path, { timeout: 5000 });
try { chmodSync(path, 0o600); } catch {  }
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -8192;");
// better-auth owns its own transactions; a separate connection prevents it from
// interleaving with the bot's BEGIN IMMEDIATE on the shared singleton.
export const authDb = new DatabaseSync(path, { timeout: 5000 });
authDb.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;");
for (const suffix of ["-wal", "-shm"]) { try { chmodSync(path + suffix, 0o600); } catch {  } }
db.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
const migrations = join(moduleDir, "migrations");
let txDepth = 0;
for (const name of readdirSync(migrations).filter((file) => /^\d+_.+\.sql$/.test(file)).sort()) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (db.prepare("SELECT 1 FROM _migrations WHERE name = ?").get(name)) break;
    try {
      withTransaction(() => {
        db.exec(readFileSync(join(migrations, name), "utf8"));
        db.prepare("INSERT INTO _migrations VALUES (?,?)").run(name, Date.now());
      });
      break;
    } catch (error) {
      if (db.prepare("SELECT 1 FROM _migrations WHERE name = ?").get(name)) break;
      if (attempt === 3) throw error;
      await sleep(50 * (attempt + 1));
    }
  }
}
// Backfill schema objects for databases created before the baseline was updated.
// Migrations are applied only once, so existing installations need these
// idempotent guards to start with the current code.
function hasColumn(table: string, column: string): boolean {
  return (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).some(row => row.name === column);
}

function ensureColumn(table: string, column: string, definition: string): void {
  if (!hasColumn(table, column)) db.exec(`ALTER TABLE "${table}" ADD COLUMN ${definition}`);
}

withTransaction(() => {
  db.exec(`
CREATE TABLE IF NOT EXISTS guild_settings_version (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
)`);
  ensureColumn("dashboard_audit", "actor_account_id", "actor_account_id TEXT");
  ensureColumn("temp_channels", "config_json", "config_json TEXT NOT NULL DEFAULT '{}'");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_panels_message_unique ON self_role_panels(guild_id, channel_id, message_id) WHERE message_id IS NOT NULL");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_cleanup_markers_guild_target ON cleanup_markers(guild_id, target)");
});

export function closeDatabase() { db.close(); authDb.close(); }
export const inTransaction = (): boolean => txDepth > 0;

// Nested calls use savepoints; top-level BEGIN IMMEDIATE avoids lock-upgrade deadlocks.
export function withTransaction<T>(fn: () => T): T {
  if (txDepth > 0) {
    txDepth++;
    const savepoint = `sp_${txDepth}`;
    try {
      db.exec(`SAVEPOINT ${savepoint}`);
      const result = synchronous(fn());
      db.exec(`RELEASE ${savepoint}`);
      return result;
    } catch (error) {
      try { db.exec(`ROLLBACK TO ${savepoint}`); db.exec(`RELEASE ${savepoint}`); } catch {  }
      throw error;
    } finally { txDepth--; }
  }
  db.exec("BEGIN IMMEDIATE");
  txDepth++;
  try { const result = synchronous(fn()); db.exec("COMMIT"); return result; }
  catch (error) { try { db.exec("ROLLBACK"); } catch {  } throw error; }
  finally { txDepth--; }
}

function synchronous<T>(result: T): T {
  if (result && typeof (result as { then?: unknown }).then === "function") {
    throw new Error("withTransaction callback must be synchronous");
  }
  return result;
}
