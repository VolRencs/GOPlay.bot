import { DatabaseSync, type SQLInputValue, type StatementResultingChanges, type StatementSync } from "node:sqlite";
import { chmodSync, existsSync, readdirSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const moduleDir = import.meta.dirname;
function findProjectRoot(start: string): string {
  let current = start;
  for (let depth = 0; depth < 12; depth++) {
    if (existsSync(join(current, "package.json")) && existsSync(join(current, "src", "db", "migrations"))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}
const projectRoot = findProjectRoot(moduleDir);
const configuredPath = process.env.DATABASE_PATH ?? "data/bot.sqlite";
const path = isAbsolute(configuredPath) ? configuredPath : join(projectRoot, configuredPath);
mkdirSync(dirname(path), { recursive: true });
// WAL lets dashboard reads run while the bot writes.
export const db = new DatabaseSync(path, { timeout: 5000 });
try { chmodSync(path, 0o600); } catch {  }
db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -8192;");
// better-auth owns its own transactions; a separate connection prevents it from
// interleaving with the bot's BEGIN IMMEDIATE on the shared singleton.
export const authDb = new DatabaseSync(path, { timeout: 5000 });
authDb.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
for (const suffix of ["-wal", "-shm"]) { try { chmodSync(path + suffix, 0o600); } catch {  } }
db.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
const migrations = existsSync(join(moduleDir, "migrations")) ? join(moduleDir, "migrations") : join(projectRoot, "src", "db", "migrations");
let txDepth = 0;
for (const name of readdirSync(migrations).filter((file) => /^\d+_.+\.sql$/.test(file)).sort()) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (db.prepare("SELECT 1 FROM _migrations WHERE name = ?").get(name)) break;
    try {
      withTransaction(() => {
        db.exec(readFileSync(join(migrations, name), "utf8"));
        db.prepare("INSERT INTO _migrations(name, applied_at) VALUES (?,?)").run(name, Date.now());
      });
      break;
    } catch (error) {
      if (db.prepare("SELECT 1 FROM _migrations WHERE name = ?").get(name)) break;
      if (attempt === 3) throw error;
      await sleep(50 * (attempt + 1));
    }
  }
}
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

export type ReadStatement<Row> = Omit<StatementSync, "get" | "all"> & {
  get(...params: SQLInputValue[]): Row | undefined;
  all(...params: SQLInputValue[]): Row[];
};

export function read<Row>(sql: string): ReadStatement<Row> {
  return db.prepare(sql) as unknown as ReadStatement<Row>;
}

export function write(sql: string): StatementSync {
  return db.prepare(sql);
}

type UpsertStatement<Row extends Record<string, SQLInputValue>> = {
  run(row: Row): StatementResultingChanges;
};

export function upsert<Row extends Record<string, SQLInputValue>>(
  table: string,
  columns: readonly (keyof Row & string)[],
  key: readonly (keyof Row & string)[],
  update?: readonly string[],
): UpsertStatement<Row> {
  const keySet = new Set<string>(key);
  const assignments = update ?? columns.filter(column => !keySet.has(column)).map(column => `${column}=excluded.${column}`);
  const sql = `INSERT INTO ${table}(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")}) ON CONFLICT(${key.join(",")}) DO UPDATE SET ${assignments.join(",")}`;
  const statement = db.prepare(sql);
  return {
    run(row: Row) {
      return statement.run(...columns.map(column => row[column]!));
    },
  };
}
