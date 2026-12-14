import { NextResponse } from "next/server.js";
import { withTransaction } from "#db/database.ts";
import { stmt } from "#db/statements.ts";
import { guildRoute } from "#lib/guild-access.ts";
import { jsonError } from "#lib/json.ts";
import { readJsonRecord } from "#lib/http.ts";
import { deleteDiscordMessage } from "#lib/discord-api.ts";
import { logger } from "#lib/logger.ts";
import { cleanupTargetsM, type CleanupTarget } from "#lib/labels.ts";
import { recordDashboardChange } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { runCleanupTarget } from "#lib/server-cleanup.ts";
import { bumpSettingsVersion } from "#lib/settings-version.ts";
import { cleanupUnusedUploads, eventUploadsDir } from "#lib/uploads.ts";
import { applyEventRole, eventParticipants } from "#lib/events/store.ts";

const targetKeys = cleanupTargetsM.map(target => target.key);
const targetLabel = (target: CleanupTarget) => cleanupTargetsM.find(t => t.key === target)!.label.ru;

export const POST = guildRoute(async (request, { guildId, user }) => {
  const body = await readJsonRecord(request);
  const target = body?.target as CleanupTarget | undefined;
  if (!target || !targetKeys.includes(target)) return jsonError("Некорректная цель очистки.");

  // The audit row and marker are written in the cleanup transaction so the bot
  // can drop only the pending buffers affected by this target.
  const { removed, events, roleCleanup } = withTransaction(() => {
    const events = target === "events" ? stmt.eventList.all(guildId) : [];
    const roleCleanup = target === "events"
      ? events.flatMap(event => event.event_role_id
        ? eventParticipants(event.id).map(participant => ({ userId: participant.user_id, roleId: event.event_role_id! }))
        : [])
      : [];
    const removed = runCleanupTarget(guildId, target);
    stmt.cleanupMarkerSet.run(guildId, target, Date.now());
    bumpSettingsVersion(guildId);
    recordDashboardChange(guildId, user, AUDIT_SECTION.cleanup, `Очищено: ${targetLabel(target)}${target !== "audit" ? ` (${removed} записей)` : ""}`, true);
    return { removed, events, roleCleanup };
  });
  for (const item of roleCleanup) void applyEventRole(guildId, item.userId, item.roleId, false);
  let failedMessages = 0;
  let failedFiles = 0;
  if (target === "events") {
    for (const event of events) {
      if (!event.channel_id || !event.message_id) continue;
      if (!(await deleteDiscordMessage(event.channel_id, event.message_id))) {
        failedMessages++;
        logger.warn("[CLEANUP] Не удалось удалить сообщение события", guildId, event.id);
      }
    }
    failedFiles = await cleanupUnusedUploads(eventUploadsDir(guildId), [], () => [], 0);
  }
  const warning = [
    failedMessages ? `Не удалось удалить сообщений в Discord: ${failedMessages}.` : "",
    failedFiles ? `Не удалось удалить файлов: ${failedFiles}.` : "",
  ].filter(Boolean).join(" ");
  return NextResponse.json({ ok: true, removed, ...(warning ? { warning } : {}) });
});
