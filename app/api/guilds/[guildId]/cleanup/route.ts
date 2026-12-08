import { NextResponse } from "next/server.js";
import { withTransaction } from "#db/database.ts";
import { stmt } from "#db/statements.ts";
import { discordFetch, guildRoute, jsonError, readJsonRecord } from "#lib/guild-access.ts";
import { logger } from "#lib/logger.ts";
import { cleanupTargetsM, type CleanupTarget } from "#lib/labels.ts";
import { recordDashboardChange } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { runCleanupTarget } from "#lib/server-cleanup.ts";
import { cleanupUnusedUploads, eventUploadsDir } from "#lib/uploads.ts";

const targetKeys = cleanupTargetsM.map(target => target.key);
const targetLabel = (target: CleanupTarget) => cleanupTargetsM.find(t => t.key === target)!.label.ru;

export const POST = guildRoute(async (request, { guildId, user }) => {
  const body = await readJsonRecord(request);
  const target = body?.target as CleanupTarget | undefined;
  if (!target || !targetKeys.includes(target)) return jsonError("Некорректная цель очистки.");

  const events = target === "events" ? stmt.eventList.all(guildId) : [];
  // The audit row and marker are written in the cleanup transaction so the bot
  // can drop only the pending buffers affected by this target.
  const removed = withTransaction(() => {
    const removed = runCleanupTarget(guildId, target);
    stmt.cleanupMarkerSet.run(guildId, target, Date.now());
    recordDashboardChange(guildId, user, AUDIT_SECTION.cleanup, `Очищено: ${targetLabel(target)}${target !== "audit" ? ` (${removed} записей)` : ""}`, true);
    return removed;
  });
  let failedMessages = 0;
  if (target === "events") {
    for (const event of events) {
      if (!event.channel_id || !event.message_id) continue;
      try {
        const response = await discordFetch(`/channels/${event.channel_id}/messages/${event.message_id}`, { method: "DELETE" });
        if (!response.ok && response.status !== 404) { failedMessages++; logger.warn("[CLEANUP] Не удалось удалить сообщение события", guildId, event.id, response.status); }
      } catch (error) {
        failedMessages++;
        logger.warn("[CLEANUP] Не удалось удалить сообщение события", guildId, event.id, error);
      }
    }
    await cleanupUnusedUploads(eventUploadsDir(guildId), [], () => []);
  }
  return NextResponse.json({ ok: true, removed, ...(failedMessages ? { warning: `Не удалось удалить сообщений в Discord: ${failedMessages}.` } : {}) });
});
