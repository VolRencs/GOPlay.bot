import { withTransaction } from "../db/database.ts";
import { stmt } from "../db/statements.ts";
import { forgetGuildMessages } from "../db/message-cache.ts";
import { clearWarns } from "./warns.ts";
import { deleteEventsByGuild } from "./events/store.ts";
import { invalidateMusicSettings } from "./music-settings.ts";
import { DAY_MS } from "./constants.ts";
import type { CleanupTarget } from "./labels.ts";

const statsDeletes = [stmt.cleanupStatsMetrics, stmt.cleanupStatsChannelStats, stmt.cleanupStatsUserStats, stmt.cleanupStatsHourlyMessages];

/** Detects cleanup markers written after process start / the previous flush. */
export function createCleanupGate(targets: ReadonlySet<string>) {
  const last = new Map<string, number>();
  const markers = new Map<string, { at: number; target: string }>();
  const startedAt = Date.now();
  return {
    begin() { markers.clear(); },
    check(guildId: string): boolean {
      let marker = markers.get(guildId);
      if (!marker) {
        const row = stmt.cleanupMarker.get(guildId);
        marker = { at: Number(row?.updated_at ?? 0), target: row?.target ?? "" };
        markers.set(guildId, marker);
      }
      const previous = last.get(guildId);
      const changed = (previous !== undefined && marker.at > previous) || (previous === undefined && marker.at >= startedAt);
      return changed && targets.has(marker.target);
    },
    commit() {
      for (const [guildId, marker] of markers) last.set(guildId, marker.at);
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
    stmt.cleanupGuild.run(guildId);
  });
}

export function pruneOldEvents(): void {
  stmt.eventsPrune.run(Date.now() - 90 * DAY_MS);
}
