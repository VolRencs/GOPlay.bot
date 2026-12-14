import { NextResponse } from "next/server.js";
import { adminRoute } from "#lib/guild-access.ts";
import { discordFetch } from "#lib/discord-api.ts";
import { isSnowflake } from "#lib/ids.ts";
import { jsonError } from "#lib/json.ts";
import { readJsonRecord } from "#lib/http.ts";
import { wipeGuildData } from "#lib/server-cleanup.ts";
import { deleteGuildFiles } from "#lib/uploads.ts";
import { invalidateAdminCache } from "#lib/admin-cache.ts";
import { stmt } from "#db/statements.ts";
import { logger } from "#lib/logger.ts";

export const POST = adminRoute<{ id: string }>(async (request, { id: guildId }) => {
  if (!isSnowflake(guildId)) return jsonError("Некорректный идентификатор сервера.");
  const body = await readJsonRecord(request);
  if (body?.confirm !== true) return jsonError("Подтвердите действие.", 400);
  const wipe = body.wipe === true;

  let leftOnDiscord = true;
  try {
    const response = await discordFetch(`/users/@me/guilds/${guildId}`, { method: "DELETE" });
    if (response.status === 404) leftOnDiscord = false;
    else if (!response.ok) return jsonError(`Discord ответил ${response.status}.`, 502);
  } catch {
    return jsonError("Не удалось связаться с Discord.", 502);
  }

  if (wipe) {
    const tempChannels = stmt.tempAll.all().filter(row => row.guild_id === guildId).map(row => row.channel_id);
    for (const channelId of tempChannels) {
      await discordFetch(`/channels/${channelId}`, { method: "DELETE" }).catch(error => logger.warn("[ADMIN] Не удалось удалить временный канал", guildId, channelId, error));
    }
    wipeGuildData(guildId);
  }
  invalidateAdminCache();
  const fileErrors = wipe ? await deleteGuildFiles(guildId) : [];

  return NextResponse.json({
    ok: true,
    leftOnDiscord,
    wiped: wipe && fileErrors.length === 0,
    ...(fileErrors.length ? { warning: `Данные в БД удалены, но не удалось удалить: ${fileErrors.join(", ")}.` } : {}),
  });
});
