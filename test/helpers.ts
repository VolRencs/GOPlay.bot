import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import type { DatabaseSync } from "node:sqlite";

export function useTempDb(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const path = join(dir, "bot.sqlite");
  process.env.DATABASE_PATH = path;
  after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {  } });
  return path;
}

export async function seedGuilds(ids: string[]): Promise<void> {
  const { db } = await import("../src/db/database.ts");
  for (const id of ids) db.prepare("INSERT OR IGNORE INTO guilds(id,name) VALUES(?,?)").run(id, id);
}

export function markCleanup(db: DatabaseSync, guildId: string, target: string, updatedAt: number): void {
  db.prepare("INSERT INTO cleanup_markers(guild_id,target,updated_at) VALUES(?,?,?) ON CONFLICT(guild_id,target) DO UPDATE SET updated_at=excluded.updated_at")
    .run(guildId, target, updatedAt);
}

export async function withToken<T>(token: string, run: () => Promise<T>): Promise<T> {
  const previous = process.env.DISCORD_TOKEN;
  process.env.DISCORD_TOKEN = token;
  try { return await run(); }
  finally { if (previous === undefined) delete process.env.DISCORD_TOKEN; else process.env.DISCORD_TOKEN = previous; }
}
