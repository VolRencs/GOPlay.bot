import { readFile } from "node:fs/promises";
import { adminQueries, stmt } from "../db/statements.ts";
import { ttlCacheAsync } from "./cache.ts";
import { projectPath } from "./paths.ts";
import { deleteGuildFiles } from "./uploads.ts";
import { DAY_MS } from "./constants.ts";
import { discordFetch } from "./discord-api.ts";
import { ApiError } from "./json.ts";
import { isSnowflake } from "./ids.ts";
import { logger } from "./logger.ts";
import { wipeGuildData } from "./server-cleanup.ts";
import { invalidateBotGuildsCache } from "./guild-access.ts";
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

function invalidateAdminCache(): void {
  adminCache.delete("admin");
  memberTotal.delete("total");
}

type AdminRemoveResult = { ok: true; leftOnDiscord: boolean; wiped: boolean; warning?: string };

/** Removes the bot from a guild, optionally wiping its data and files. */
export async function removeGuildFromBot(guildId: string, body: Record<string, unknown>): Promise<AdminRemoveResult> {
  if (!isSnowflake(guildId)) throw new ApiError(400, "Некорректный идентификатор сервера.");
  if (body.confirm !== true) throw new ApiError(400, "Подтвердите действие.");
  const wipe = body.wipe === true;

  if (wipe) {
    const tempChannels = stmt.tempAllByGuild.all(guildId).map(row => row.channel_id);
    await Promise.allSettled(tempChannels.map(channelId =>
      discordFetch(`/channels/${channelId}`, { method: "DELETE" })
        .catch(error => logger.warn("[ADMIN] Не удалось удалить временный канал", guildId, channelId, error)),
    ));
  }

  let leftOnDiscord = true;
  try {
    const response = await discordFetch(`/users/@me/guilds/${guildId}`, { method: "DELETE" });
    if (response.status === 404) leftOnDiscord = false;
    else if (!response.ok) throw new ApiError(502, `Discord ответил ${response.status}.`);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, "Не удалось связаться с Discord.");
  }

  if (wipe) wipeGuildData(guildId);
  invalidateAdminCache();
  invalidateBotGuildsCache();
  const fileErrors = wipe ? await deleteGuildFiles(guildId) : [];

  return {
    ok: true,
    leftOnDiscord,
    wiped: wipe && fileErrors.length === 0,
    ...(fileErrors.length ? { warning: `Данные в БД удалены, но не удалось удалить: ${fileErrors.join(", ")}.` } : {}),
  };
}
