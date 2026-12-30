import type { RankCardId } from "../../contracts/achievements.ts";
import { stmt } from "../../db/statements.ts";
import { levelSettingsFor } from "../../settings/index.ts";
import { levelProgress } from "../levels.ts";
import { memberAchievementProgress } from "../achievements/service.ts";
import { rankCardForUser } from "../user-preferences.ts";

export type RankCardData = {
  card: RankCardId;
  level: number;
  xp: number;
  current: number;
  needed: number;
  progress: number;
  rank: number;
  messages: number;
  voiceSeconds: number;
  musicTracks: number;
  unlockedAchievements: number;
  totalAchievements: number;
  maxedSeries: number;
  totalSeries: number;
};

export function rankCardData(guildId: string, userId: string): RankCardData {
  const settings = levelSettingsFor(guildId);
  const row = stmt.levelRow.get(guildId, userId);
  const xp = row?.xp ?? 0;
  const progress = levelProgress(xp, settings.base_xp, settings.growth_percent);
  const rank = stmt.levelRank.get(guildId, xp)?.rank ?? 1;
  const series = memberAchievementProgress(guildId, userId);
  const music = series.find(entry => entry.key === "music");
  const unlockedAchievements = series.reduce((sum, entry) => sum + entry.tiers.filter(tier => tier.unlockedAt !== null).length, 0);
  const totalAchievements = series.reduce((sum, entry) => sum + entry.tiers.length, 0);
  const maxedSeries = series.filter(entry => entry.tier >= entry.maxTier).length;
  return {
    card: rankCardForUser(userId),
    level: row?.level ?? progress.level,
    xp,
    current: progress.current,
    needed: progress.needed,
    progress: progress.needed > 0 ? Math.min(1, Math.max(0, progress.current / progress.needed)) : 1,
    rank,
    messages: row?.messages ?? 0,
    voiceSeconds: row?.voice_seconds ?? 0,
    musicTracks: music?.progress ?? 0,
    unlockedAchievements,
    totalAchievements,
    maxedSeries,
    totalSeries: series.length,
  };
}
