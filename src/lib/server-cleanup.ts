import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { withTransaction } from "../db/database.ts";
import { stmt } from "../db/statements.ts";
import { forgetGuildMessages } from "../db/message-cache.ts";
import { applyEventRole, deleteEventsByGuild } from "./events/store.ts";
import { bumpSettingsVersion, invalidateGuildCaches } from "./settings-cache.ts";
import { DAY_MS } from "./constants.ts";
import { after } from "./errors.ts";
import { deleteDiscordMessage } from "./discord-api.ts";
import { commitGuildChange, recordDashboardChange } from "./dashboard-audit.ts";
import { AUDIT_SECTION, cleanupTargetsM, type CleanupTarget } from "./labels.ts";
import { eventUploadsDir } from "./uploads.ts";
import { eventImageNames } from "./assets.ts";
import { ApiError } from "./json.ts";
import { logger } from "./logger.ts";
import { deleteGuildAchievementProgress } from "../db/achievements.ts";
const statsDeletes = [stmt.cleanupStatsMetrics, stmt.cleanupStatsChannelStats, stmt.cleanupStatsUserStats, stmt.cleanupStatsHourlyMessages];

/** Detects cleanup markers written after process start / the previous flush. */
export function createCleanupGate(targets: ReadonlySet<string>) {
  const last = new Map<string, number>();
  const markers = new Map<string, Map<string, number>>();
  const startedAt = Date.now();
  const key = (guildId: string, target: string) => `${guildId}:${target}`;
  return {
    begin() { markers.clear(); },
    check(guildId: string): boolean {
      let guildMarkers = markers.get(guildId);
      if (!guildMarkers) {
        guildMarkers = new Map(stmt.cleanupMarkers.all(guildId).map(row => [row.target, Number(row.updated_at)]));
        markers.set(guildId, guildMarkers);
      }
      for (const target of targets) {
        const at = guildMarkers.get(target) ?? 0;
        const previous = last.get(key(guildId, target));
        const changed = (previous !== undefined && at > previous) || (previous === undefined && at >= startedAt);
        if (changed) return true;
      }
      return false;
    },
    commit() {
      for (const [guildId, guildMarkers] of markers) for (const [target, at] of guildMarkers) last.set(key(guildId, target), at);
      markers.clear();
    },
  };
}

function runCleanupTarget(guildId: string, target: CleanupTarget): number {
  if (target === "audit") return withTransaction(() => Number(stmt.cleanupAudit.run(guildId).changes));
  if (target === "appeals") return withTransaction(() => {
    const removed = Number(stmt.cleanupAppeals.run(guildId).changes);
    stmt.cleanupAppealCounter.run(guildId);
    return removed;
  });
  if (target === "warns") return clearWarns(guildId, null);
  if (target === "levels") return Number(stmt.cleanupLevels.run(guildId).changes);
  if (target === "achievements") return withTransaction(() => deleteGuildAchievementProgress(guildId));
  if (target === "events") return deleteEventsByGuild(guildId);
  if (target === "stats") return withTransaction(() => {
    let removed = 0;
    for (const del of statsDeletes) removed += Number(del.run(guildId).changes);
    return removed;
  });
  throw new Error(`Unknown cleanup target: ${String(target)}`);
}

export function wipeGuildData(guildId: string) {
  withTransaction(() => {
    // events, music_settings and message_cache have no guild FK; everything else cascades from guilds.
    deleteEventsByGuild(guildId);
    invalidateGuildCaches(guildId);
    stmt.cleanupMusic.run(guildId);
    forgetGuildMessages(guildId);
    stmt.cleanupMessageCache.run(guildId);
    if (stmt.guildName.get(guildId)) {
      bumpSettingsVersion(guildId);
      stmt.cleanupGuild.run(guildId);
    }
  });
}

export function pruneOldEvents(): void {
  stmt.eventsPrune.run(Date.now() - 90 * DAY_MS);
}

export function clearWarns(guildId: string, userId: string | null): number {
  return withTransaction(() => {
    stmt.appealDeleteForWarns.run(guildId, userId, userId);
    return Number(stmt.warnDelete.run(guildId, userId, userId).changes);
  });
}

const cleanupTargetKeys = cleanupTargetsM.map(target => target.key);
const cleanupTargetLabel = (target: CleanupTarget) => cleanupTargetsM.find(entry => entry.key === target)!.label.ru;

/** Runs a dashboard cleanup target, recording audit/marker and removing Discord messages/files. */
export async function runGuildCleanup(guildId: string, user: { id: string; name: string }, rawTarget: unknown): Promise<{ ok: true; removed: number; warning?: string }> {
  const target = rawTarget as CleanupTarget | undefined;
  if (!target || !cleanupTargetKeys.includes(target)) throw new ApiError(400, "Некорректная цель очистки.");

  // Collect the Discord/file snapshot inside the same transaction as the cleanup,
  // so concurrently created events cannot be deleted from the DB without their side effects.
  const { events, roleCleanup, removed } = commitGuildChange(
    guildId,
    () => {
      const snapshot = target === "events" ? stmt.eventList.all(guildId) : [];
      const eventById = new Map(snapshot.map(event => [event.id, event]));
      const cleanup = target === "events"
        ? stmt.eventParticipantsByGuild.all(guildId).flatMap(participant => {
            const roleId = eventById.get(participant.eventId)?.event_role_id;
            return roleId ? [{ userId: participant.userId, roleId }] : [];
          })
        : [];
      const count = runCleanupTarget(guildId, target);
      stmt.cleanupMarkerSet.run(guildId, target, Date.now());
      return { events: snapshot, roleCleanup: cleanup, removed: count };
    },
    result => recordDashboardChange(guildId, user, AUDIT_SECTION.cleanup, `Очищено: ${cleanupTargetLabel(target)}${target !== "audit" ? ` (${result.removed} записей)` : ""}`, true),
  );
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
  return { ok: true, removed, ...(warning ? { warning } : {}) };
}
