import {
  achievementCounterRows, achievementLevelMetrics, hasUnlockedCard, incrementAchievementCounter,
  insertMemberAchievement, insertUnlockedCard, memberAchievementRows, profileAchievementGuilds, unlockedCardRows,
} from "../../db/achievements.ts";
import type {
  AchievementSeriesProgressDto, GuildAchievementsDto, RankCardId,
} from "../../contracts/achievements.ts";
import { isRankCardId } from "../../contracts/achievements.ts";
import { achievementsSettingsFor } from "../../settings/index.ts";
import { isBaseRankCard, rankCardIdsInOrder } from "../rank/designs.ts";
import {
  ACHIEVEMENT_SERIES, achievementSeries, maxTierOf,
  type AchievementMetric, type AchievementSeriesDefinition,
} from "./catalog.ts";

export type CounterMetric = "events_joined" | "appeals_approved" | "music_tracks";
export type AchievementMetrics = Record<AchievementMetric, number>;
export type AchievementUnlock = { seriesKey: string; tier: number; unlockedAt: number; cardId: string | null };

export function achievementMetrics(guildId: string, userId: string): AchievementMetrics {
  const levels = achievementLevelMetrics(guildId, userId);
  const counters = new Map(achievementCounterRows(guildId, userId).map(row => [row.metric, Number(row.value)]));
  return {
    messages: levels?.messages ?? 0,
    voice_seconds: levels?.voice_seconds ?? 0,
    level: levels?.level ?? 0,
    events_joined: counters.get("events_joined") ?? 0,
    appeals_approved: counters.get("appeals_approved") ?? 0,
    music_tracks: counters.get("music_tracks") ?? 0,
  };
}

export function achievementMetricActive(guildId: string, metric: AchievementMetric): boolean {
  const config = achievementsSettingsFor(guildId);
  if (!config.enabled) return false;
  return config.series.some(entry => entry.enabled && achievementSeries(entry.key).metric === metric);
}

function unlockedBySeries(guildId: string, userId: string): Map<string, Map<number, number>> {
  const result = new Map<string, Map<number, number>>();
  for (const row of memberAchievementRows(guildId, userId)) {
    let tiers = result.get(row.series_key);
    if (!tiers) { tiers = new Map<number, number>(); result.set(row.series_key, tiers); }
    tiers.set(row.tier, row.unlocked_at);
  }
  return result;
}

function ensureMaxCard(userId: string, series: AchievementSeriesDefinition, tiers: Map<number, number>, now: number): string | null {
  const maxTier = maxTierOf(series);
  if (!tiers.has(maxTier)) return null;
  insertUnlockedCard(userId, series.cardId, now);
  return series.cardId;
}

export function evaluateAchievements(guildId: string, userId: string): AchievementUnlock[] {
  const config = achievementsSettingsFor(guildId);
  if (!config.enabled) return [];
  const enabledSeries = new Map(config.series.map(entry => [entry.key, entry.enabled]));
  const metrics = achievementMetrics(guildId, userId);
  const existing = unlockedBySeries(guildId, userId);
  const now = Date.now();
  const unlocks: AchievementUnlock[] = [];

  for (const series of ACHIEVEMENT_SERIES) {
    if (enabledSeries.get(series.key) === false) continue;
    let tiers = existing.get(series.key);
    if (!tiers) { tiers = new Map<number, number>(); existing.set(series.key, tiers); }
    const progress = metrics[series.metric];
    for (const tier of series.tiers) {
      if (progress < tier.target || tiers.has(tier.tier)) continue;
      if (!insertMemberAchievement(guildId, userId, series.key, tier.tier, now)) continue;
      tiers.set(tier.tier, now);
      unlocks.push({ seriesKey: series.key, tier: tier.tier, unlockedAt: now, cardId: null });
    }
    const cardId = ensureMaxCard(userId, series, tiers, now);
    if (cardId) {
      const last = unlocks.find(entry => entry.seriesKey === series.key && entry.tier === maxTierOf(series));
      if (last) last.cardId = cardId;
    }
  }

  const allMaxed = ACHIEVEMENT_SERIES.every(series => existing.get(series.key)?.has(maxTierOf(series)));
  if (allMaxed) insertUnlockedCard(userId, "legend", now);
  return unlocks;
}

export function evaluateActivityAchievements(guildId: string, userIds: readonly string[]): void {
  if (!achievementMetricActive(guildId, "messages") && !achievementMetricActive(guildId, "voice_seconds") && !achievementMetricActive(guildId, "level")) return;
  for (const userId of new Set(userIds)) evaluateAchievements(guildId, userId);
}

export function recordAchievementMetric(guildId: string, userId: string, metric: CounterMetric, delta = 1): AchievementUnlock[] {
  incrementAchievementCounter(guildId, userId, metric, delta);
  return evaluateAchievements(guildId, userId);
}

export function memberAchievementProgress(guildId: string, userId: string): AchievementSeriesProgressDto[] {
  const metrics = achievementMetrics(guildId, userId);
  const unlocks = unlockedBySeries(guildId, userId);
  return ACHIEVEMENT_SERIES.map(series => {
    const unlocked = unlocks.get(series.key);
    const tiers = series.tiers.map(tier => ({
      tier: tier.tier,
      target: tier.target,
      unlockedAt: unlocked?.get(tier.tier) ?? null,
    }));
    const tier = series.tiers.reduce((highest, entry) => unlocked?.has(entry.tier) ? Math.max(highest, entry.tier) : highest, 0);
    return {
      key: series.key,
      progress: metrics[series.metric],
      tier,
      maxTier: maxTierOf(series),
      tiers,
    };
  });
}

export function profileAchievements(userId: string): GuildAchievementsDto[] {
  return profileAchievementGuilds(userId).map(row => ({
    guildId: row.guild_id,
    guildName: row.guild_name,
    series: memberAchievementProgress(row.guild_id, userId),
  }));
}

export function unlockedCardIds(userId: string): RankCardId[] {
  const unlocked = new Set<RankCardId>();
  for (const row of unlockedCardRows(userId)) if (isRankCardId(row.card_id)) unlocked.add(row.card_id);
  return rankCardIdsInOrder(unlocked);
}

export function isRankCardUnlocked(userId: string, cardId: RankCardId): boolean {
  return isBaseRankCard(cardId) || hasUnlockedCard(userId, cardId);
}

