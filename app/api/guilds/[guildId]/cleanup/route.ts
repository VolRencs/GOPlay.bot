import { after, NextResponse } from "next/server.js";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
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
import { eventUploadPrefix, eventUploadsDir, extractFilenames } from "#lib/uploads.ts";
import { applyEventRole } from "#lib/events/store.ts";
import { parseEventEmbed } from "#lib/events/embed.ts";

const targetKeys = cleanupTargetsM.map(target => target.key);
const targetLabel = (target: CleanupTarget) => cleanupTargetsM.find(t => t.key === target)!.label.ru;

function eventImageNames(embedJson: string, guildId: string): string[] {
  const embed = parseEventEmbed(embedJson);
  return extractFilenames(eventUploadPrefix(guildId), [embed.thumbnail?.url, embed.image?.url]);
}

export const POST = guildRoute(async (request, { guildId, user }) => {
  const body = await readJsonRecord(request);
  const target = body?.target as CleanupTarget | undefined;
  if (!target || !targetKeys.includes(target)) return jsonError("Некорректная цель очистки.");

  // The audit row and marker are written in the cleanup transaction so the bot
  // can drop only the pending buffers affected by this target.
  const { removed, events, roleCleanup } = withTransaction(() => {
    const events = target === "events" ? stmt.eventList.all(guildId) : [];
    const eventById = new Map(events.map(event => [event.id, event]));
    const roleCleanup = target === "events"
      ? stmt.eventParticipantsByGuild.all(guildId).flatMap(participant => {
          const roleId = eventById.get(participant.eventId)?.event_role_id;
          return roleId ? [{ userId: participant.userId, roleId }] : [];
        })
      : [];
    const removed = runCleanupTarget(guildId, target);
    stmt.cleanupMarkerSet.run(guildId, target, Date.now());
    bumpSettingsVersion(guildId);
    recordDashboardChange(guildId, user, AUDIT_SECTION.cleanup, `Очищено: ${targetLabel(target)}${target !== "audit" ? ` (${removed} записей)` : ""}`, true);
    return { removed, events, roleCleanup };
  });
  if (roleCleanup.length) {
    after(async () => {
      await Promise.allSettled(roleCleanup.map(item => applyEventRole(guildId, item.userId, item.roleId, false)));
    });
  }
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
    const remaining = new Set(stmt.eventEmbeds.all(guildId).flatMap(row => eventImageNames(row.embed_json, guildId)));
    const removedFiles = new Set(events.flatMap(event => eventImageNames(event.embed_json, guildId)));
    for (const filename of removedFiles) {
      if (remaining.has(filename)) continue;
      try {
        await unlink(join(eventUploadsDir(guildId), filename));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          failedFiles++;
          logger.warn("[CLEANUP] Не удалось удалить файл события", guildId, filename, error);
        }
      }
    }
  }
  const warning = [
    failedMessages ? `Не удалось удалить сообщений в Discord: ${failedMessages}.` : "",
    failedFiles ? `Не удалось удалить файлов: ${failedFiles}.` : "",
  ].filter(Boolean).join(" ");
  return NextResponse.json({ ok: true, removed, ...(warning ? { warning } : {}) });
});
