import { readFile } from "node:fs/promises";
import { adminQueries } from "../db/statements.ts";
import { ttlCacheAsync } from "./cache.ts";
import { projectPath } from "./uploads.ts";
import { DAY_MS } from "./constants.ts";
import { discordFetch } from "./discord-api.ts";
import { isoDay } from "./format.ts";
import type { AdminDataDto } from "../contracts/dashboard.ts";

async function botStatus(): Promise<{ online: boolean; uptimeMs: number | null }> {
  try {
    const hb = JSON.parse(await readFile(projectPath("data", "heartbeat"), "utf8")) as { startedAt?: number; ts?: number };
    if (typeof hb.startedAt !== "number" || typeof hb.ts !== "number") return { online: false, uptimeMs: null };
    const online = Date.now() - hb.ts < 3 * 60_000;
    return { online, uptimeMs: online ? Date.now() - hb.startedAt : null };
  } catch {
    return { online: false, uptimeMs: null };
  }
}

const memberTotal = ttlCacheAsync<string, number>(async () => {
  const response = await discordFetch("/users/@me/guilds?with_counts=true");
  if (!response.ok) throw new Error(`Discord ответил ${response.status}.`);
  const guilds = await response.json() as { approximate_member_count?: number }[];
  return guilds.reduce((sum, g) => sum + (g.approximate_member_count ?? 0), 0);
}, 60_000);

export const adminCache = ttlCacheAsync<string, AdminDataDto>(async () => {
  // Day buckets include today; 7d means today plus the previous six days.
  const cutoff = isoDay(Date.now() - 6 * DAY_MS);
  const activity = adminQueries.activity7d.get(cutoff)!;
  const members = await memberTotal.get("total").catch(() => null);
  const rows = adminQueries.guilds.all();
  return {
    ...(await botStatus()),
    guildCount: rows.length,
    messages7d: Number(activity.m),
    moderation7d: Number(activity.mod),
    members,
    guilds: rows.map(g => ({ id: g.id, name: g.name, messages: Number(g.messages), panels: Number(g.panels), events: Number(g.events) })),
  };
}, 30_000);

export function invalidateAdminCache(): void {
  adminCache.delete("admin");
  memberTotal.delete("total");
}
