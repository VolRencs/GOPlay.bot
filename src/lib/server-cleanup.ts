import { withTransaction } from "../db/database.ts";
import { stmt } from "../db/statements.ts";
import { forgetGuildMessages } from "../db/message-cache.ts";
import { deleteEventsByGuild } from "./events/store.ts";
import { invalidateMusicSettings } from "./settings-views.ts";
import { bumpSettingsVersion } from "./settings-cache.ts";
import { DAY_MS } from "./constants.ts";
import type { CleanupTarget } from "./labels.ts";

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

export function runCleanupTarget(guildId: string, target: CleanupTarget): number {
  if (target === "audit") return withTransaction(() => Number(stmt.cleanupAudit.run(guildId).changes));
  if (target === "appeals") return withTransaction(() => {
    const removed = Number(stmt.cleanupAppeals.run(guildId).changes);
    stmt.cleanupAppealCounter.run(guildId);
    return removed;
  });
  if (target === "warns") return clearWarns(guildId, null);
  if (target === "levels") return Number(stmt.cleanupLevels.run(guildId).changes);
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
    invalidateMusicSettings(guildId);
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
