import { profileQueries, userPreferencesQueries } from "../db/statements.ts";
import type { ProfileData, UserPreferencesDto } from "../contracts/dashboard.ts";
import { isRankCardId, type RankCardId } from "../contracts/achievements.ts";
import { DEFAULT_THEME, isThemeId, type ThemeId } from "./themes.ts";
import { profileAchievements, isRankCardUnlocked, unlockedCardIds } from "./achievements/service.ts";
import { DEFAULT_RANK_CARD } from "./rank/designs.ts";
import { storedReason } from "./format.ts";

export function readPreferences(discordId: string): UserPreferencesDto {
  const row = discordId ? userPreferencesQueries.get.get(discordId) : undefined;
  return {
    theme: row && isThemeId(row.theme) ? row.theme : DEFAULT_THEME,
    dmLevels: row ? Boolean(row.dm_levels) : true,
    dmEvents: row ? Boolean(row.dm_events) : true,
    dmAppeals: row ? Boolean(row.dm_appeals) : true,
    rankCard: row && isRankCardId(row.rank_card) ? row.rank_card : DEFAULT_RANK_CARD,
  };
}

export function rankCardForUser(discordId: string): RankCardId {
  const selected = discordId ? userPreferencesQueries.get.get(discordId)?.rank_card : undefined;
  if (!selected || !isRankCardId(selected)) return DEFAULT_RANK_CARD;
  return isRankCardUnlocked(discordId, selected) ? selected : DEFAULT_RANK_CARD;
}

export function setRankCardPreference(discordId: string, card: unknown): boolean {
  if (!isRankCardId(card) || !isRankCardUnlocked(discordId, card)) return false;
  const now = Date.now();
  userPreferencesQueries.setRankCard.run(discordId, card, now, now);
  return true;
}

export function themeForAccount(accountId: string | undefined): ThemeId {
  if (!accountId) return DEFAULT_THEME;
  const saved = userPreferencesQueries.get.get(accountId)?.theme;
  return saved && isThemeId(saved) ? saved : DEFAULT_THEME;
}

export function setThemePreference(discordId: string, theme: string): boolean {
  if (!isThemeId(theme)) return false;
  const now = Date.now();
  userPreferencesQueries.setTheme.run(discordId, theme, now, now);
  return true;
}

export function setNotificationPreferences(
  discordId: string,
  preferences: { dmLevels: boolean; dmEvents: boolean; dmAppeals: boolean },
): void {
  const now = Date.now();
  userPreferencesQueries.setNotifications.run(
    discordId,
    +preferences.dmLevels,
    +preferences.dmEvents,
    +preferences.dmAppeals,
    now,
    now,
  );
}

function eventTitle(embedJson: string): string {
  try {
    const title = (JSON.parse(embedJson) as { title?: unknown }).title;
    if (typeof title === "string" && title.trim()) return title;
  } catch { /* повреждённый embed — используем заголовок по умолчанию */ }
  return "Без названия";
}

export function loadProfile(discordId: string): ProfileData {
  return {
    levels: profileQueries.levels.all(discordId),
    activity: profileQueries.activity.all(discordId),
    moderation: profileQueries.moderation.all(discordId).map(row => ({ ...row, reason: storedReason(row.reason) })),
    appeals: profileQueries.appeals.all(discordId),
    events: profileQueries.events.all(discordId).map(row => ({
      id: row.id,
      guildId: row.guildId,
      guildName: row.guildName,
      title: eventTitle(row.embedJson),
      scheduledAt: row.scheduledAt,
      status: row.status,
      waitlist: Boolean(row.waitlist),
    })),
    achievements: profileAchievements(discordId),
    rankCard: rankCardForUser(discordId),
    unlockedCards: unlockedCardIds(discordId),
  };
}
