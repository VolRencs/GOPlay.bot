import { read, write } from "./database.ts";

export type AchievementSettingsRow = {
  guild_id: string;
  enabled: number;
  notify_enabled: number;
  notify_channel_id: string | null;
};

type AchievementOverrideRow = { series_key: string; enabled: number };
type MemberAchievementRow = { series_key: string; tier: number; unlocked_at: number; announced_at: number | null };
type PendingAchievementRow = { guild_id: string; user_id: string; series_key: string; tier: number; unlocked_at: number };
type CounterRow = { metric: string; value: number };
type UnlockedCardRow = { card_id: string; unlocked_at: number };
type LevelMetricRow = { xp: number; level: number; messages: number; voice_seconds: number };
type ProfileGuildRow = { guild_id: string; guild_name: string };

const settingsGet = read<AchievementSettingsRow>("SELECT guild_id,enabled,notify_enabled,notify_channel_id FROM achievement_settings WHERE guild_id=?");
const settingsUpsert = write(`
INSERT INTO achievement_settings(guild_id,enabled,notify_enabled,notify_channel_id)
VALUES(?,?,?,?)
ON CONFLICT(guild_id) DO UPDATE SET
  enabled=excluded.enabled,
  notify_enabled=excluded.notify_enabled,
  notify_channel_id=excluded.notify_channel_id
`);
const overridesAll = read<AchievementOverrideRow>("SELECT series_key,enabled FROM guild_achievement_overrides WHERE guild_id=?");
const overridesDelete = write("DELETE FROM guild_achievement_overrides WHERE guild_id=?");
const overridesInsert = write("INSERT INTO guild_achievement_overrides(guild_id,series_key,enabled) VALUES(?,?,?)");
const memberInsert = write("INSERT OR IGNORE INTO member_achievements(guild_id,user_id,series_key,tier,unlocked_at) VALUES(?,?,?,?,?)");
const memberAll = read<MemberAchievementRow>("SELECT series_key,tier,unlocked_at,announced_at FROM member_achievements WHERE guild_id=? AND user_id=? ORDER BY series_key,tier");
const pendingList = read<PendingAchievementRow>("SELECT guild_id,user_id,series_key,tier,unlocked_at FROM member_achievements WHERE announced_at IS NULL ORDER BY unlocked_at LIMIT ?");
const memberAnnounce = write("UPDATE member_achievements SET announced_at=? WHERE guild_id=? AND user_id=? AND series_key=? AND tier=? AND announced_at IS NULL");
const counterIncrement = write(`
INSERT INTO member_achievement_counters(guild_id,user_id,metric,value)
VALUES(?,?,?,?)
ON CONFLICT(guild_id,user_id,metric) DO UPDATE SET value=value+excluded.value
`);
const countersAll = read<CounterRow>("SELECT metric,value FROM member_achievement_counters WHERE guild_id=? AND user_id=?");
const cardsInsert = write("INSERT OR IGNORE INTO user_unlocked_cards(user_id,card_id,unlocked_at) VALUES(?,?,?)");
const cardsHas = read<{ card_id: string }>("SELECT card_id FROM user_unlocked_cards WHERE user_id=? AND card_id=? LIMIT 1");
const cardsAll = read<UnlockedCardRow>("SELECT card_id,unlocked_at FROM user_unlocked_cards WHERE user_id=? ORDER BY unlocked_at");
const levelMetricGet = read<LevelMetricRow>("SELECT xp,level,messages,voice_seconds FROM member_levels WHERE guild_id=? AND user_id=?");
const profileGuilds = read<ProfileGuildRow>(`
SELECT g.id AS guild_id, g.name AS guild_name
FROM guilds g
WHERE g.id IN (
  SELECT guild_id FROM member_levels WHERE user_id=?
  UNION SELECT guild_id FROM member_achievements WHERE user_id=?
  UNION SELECT guild_id FROM member_achievement_counters WHERE user_id=?
)
ORDER BY g.name
LIMIT 50
`);
const guildProgressDelete = write("DELETE FROM member_achievements WHERE guild_id=?");
const guildCountersDelete = write("DELETE FROM member_achievement_counters WHERE guild_id=?");

export function getAchievementSettingsRow(guildId: string): AchievementSettingsRow | undefined {
  return settingsGet.get(guildId);
}

export function saveAchievementSettingsRow(guildId: string, enabled: boolean, notifyEnabled: boolean, notifyChannelId: string | null): void {
  settingsUpsert.run(guildId, enabled ? 1 : 0, notifyEnabled ? 1 : 0, notifyChannelId);
}

export function achievementOverrideRows(guildId: string): AchievementOverrideRow[] {
  return overridesAll.all(guildId);
}

export function replaceAchievementOverrides(guildId: string, rows: readonly { series_key: string; enabled: boolean }[]): void {
  overridesDelete.run(guildId);
  for (const row of rows) overridesInsert.run(guildId, row.series_key, row.enabled ? 1 : 0);
}

export function insertMemberAchievement(guildId: string, userId: string, seriesKey: string, tier: number, unlockedAt: number): boolean {
  return Number(memberInsert.run(guildId, userId, seriesKey, tier, unlockedAt).changes) > 0;
}

export function memberAchievementRows(guildId: string, userId: string): MemberAchievementRow[] {
  return memberAll.all(guildId, userId);
}

export function pendingAchievementRows(limit: number): PendingAchievementRow[] {
  return pendingList.all(limit);
}

export function markAchievementAnnounced(guildId: string, userId: string, seriesKey: string, tier: number, at: number): void {
  memberAnnounce.run(at, guildId, userId, seriesKey, tier);
}

export function incrementAchievementCounter(guildId: string, userId: string, metric: string, delta: number): void {
  counterIncrement.run(guildId, userId, metric, delta);
}

export function achievementCounterRows(guildId: string, userId: string): CounterRow[] {
  return countersAll.all(guildId, userId);
}

export function insertUnlockedCard(userId: string, cardId: string, unlockedAt: number): boolean {
  return Number(cardsInsert.run(userId, cardId, unlockedAt).changes) > 0;
}

export function hasUnlockedCard(userId: string, cardId: string): boolean {
  return Boolean(cardsHas.get(userId, cardId));
}

export function unlockedCardRows(userId: string): UnlockedCardRow[] {
  return cardsAll.all(userId);
}

export function achievementLevelMetrics(guildId: string, userId: string): LevelMetricRow | undefined {
  return levelMetricGet.get(guildId, userId);
}

export function profileAchievementGuilds(userId: string): ProfileGuildRow[] {
  return profileGuilds.all(userId, userId, userId);
}

export function deleteGuildAchievementProgress(guildId: string): number {
  const achievements = Number(guildProgressDelete.run(guildId).changes);
  const counters = Number(guildCountersDelete.run(guildId).changes);
  return achievements + counters;
}
