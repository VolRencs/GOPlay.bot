import { read, upsert, write, type ReadStatement } from "./database.ts";
import type { AuditEntrySource } from "../contracts/dashboard.ts";
import type { EmbedSendingSource, EmbedSource } from "../contracts/embeds.ts";
import type { RolePanelRowSource, AutoroleDomain } from "../contracts/roles.ts";
import type { WelcomeDomain } from "../contracts/welcome.ts";
import type { AppealFields, AppealStatus } from "../contracts/appeals.ts";
import type { TempPresetRow } from "../contracts/tempchannels.ts";
import type { LevelReward } from "../lib/levels.ts";
import type { EventCounts, EventRow, ParticipantRow } from "../contracts/events.ts";

type GuildNameRow = { name: string };
type GuildIdRow = { id: string };
type GuildSettingsVersionRow = { guild_id: string; version: number };

type LoggingSettingsReadRow = Pick<LoggingSettingsRow, "channel_id" | "categories_json">;

export type TempChannelRow = {
  guild_id: string;
  channel_id: string;
  owner_id: string;
  panel_message_id: string | null;
  config_json: string;
};

type SelfRolePanelReadRow = {
  role_limit: number;
  role_mode: string;
  notify_enabled: number;
  notify_template: string;
};

type SelfRoleOptionEmojiRow = { role_id: string; emoji: string | null };
type MessageContentRow = { content: string };

type ReactionPanelRow = { id: number; role_mode: string; message_id: string | null; role_id: string | null; emoji: string | null };

type MusicSessionRow = {
  guild_id: string;
  channel_id: string;
  message_id: string;
};

type AutoroleSettingsRow = AutoroleDomain & { guild_id: string };

export type LevelSettingsRow = {
  guild_id: string;
  enabled: number;
  xp_per_message: number;
  message_cooldown_seconds: number;
  min_message_length: number;
  xp_per_voice_minute: number;
  base_xp: number;
  growth_percent: number;
  ignored_channel_ids_json: string;
  ignored_role_ids_json: string;
  notify_mode: string;
  notify_channel_id: string | null;
};

type MemberLevelRow = {
  guild_id: string;
  user_id: string;
  xp: number;
  level: number;
  messages: number;
  voice_seconds: number;
};

type LevelRankRow = { rank: number };
type LevelTopRow = { user_id: string; xp: number };

export type AppealPunishmentRow = {
  guild_id: string;
  user_id: string;
  type: string;
};

export type AppealRow = AppealFields;

type AppealExistingRow = { number: number; status: AppealStatus };
type AppealCounterRow = { appeal_counter: number };
type WarnRow = { reason: string | null; created_at: number };
type EventNextWaitlistedRow = { user_id: string };
type ReminderDueRow = { id: number; event_id: string };
export type EventGuildParticipantRow = { eventId: string; userId: string; joinedAt: number; waitlist: number };

type WelcomeSettingsRow = WelcomeDomain & { guild_id: string };

type LoggingSettingsRow = {
  guild_id: string;
  channel_id: string | null;
  categories_json: string;
};

export type MusicSettingsRow = {
  guild_id: string;
  command_channel_id: string | null;
  voice_channel_ids_json: string;
  allowed_role_ids_json: string;
  leave_after_seconds: number;
  playlists_enabled: number;
  playlist_role_ids_json: string;
};

type MessageCacheRow = {
  message_id: string;
  guild_id: string;
  content: string;
  created_at: number;
};

type GuildDailyMetricRow = {
  guild_id: string;
  day: string;
  joins: number;
  leaves: number;
  messages: number;
  moderation: number;
};

type GuildDailyChannelStatRow = {
  guild_id: string;
  day: string;
  channel_id: string;
  messages: number;
};

type GuildDailyUserStatRow = {
  guild_id: string;
  day: string;
  user_id: string;
  messages: number;
};

type GuildHourlyMessageRow = {
  guild_id: string;
  day: string;
  hour: number;
  messages: number;
  joins: number;
  leaves: number;
};


export const stmt = {
  guildInsert: write("INSERT OR IGNORE INTO guilds(id,name) VALUES(?,?)"),
  guildName: read<GuildNameRow>("SELECT name FROM guilds WHERE id=?"),
  guildLangUpdate: write("UPDATE guilds SET lang=? WHERE id=?"),
  guildRefresh: write("UPDATE guilds SET name=? WHERE id=? AND name<>?"),
  moderationPrune: write("DELETE FROM moderation_actions WHERE created_at < ? AND id NOT IN(SELECT punishment_id FROM appeals)"),
  guildIds: read<GuildIdRow>("SELECT id FROM guilds"),
  welcomeSettings: read<WelcomeDomain>("SELECT * FROM welcome_settings WHERE guild_id=?"),
  loggingSettings: read<LoggingSettingsReadRow>("SELECT channel_id,categories_json FROM logging_settings WHERE guild_id=?"),
  metric: upsert<GuildDailyMetricRow>(
    "guild_daily_metrics",
    ["guild_id", "day", "joins", "leaves", "messages", "moderation"],
    ["guild_id", "day"],
    ["joins=joins+excluded.joins", "leaves=leaves+excluded.leaves", "messages=messages+excluded.messages", "moderation=moderation+excluded.moderation"],
  ),
  channelMetric: upsert<GuildDailyChannelStatRow>(
    "guild_daily_channel_stats",
    ["guild_id", "day", "channel_id", "messages"],
    ["guild_id", "day", "channel_id"],
    ["messages=messages+excluded.messages"],
  ),
  userMetric: upsert<GuildDailyUserStatRow>(
    "guild_daily_user_stats",
    ["guild_id", "day", "user_id", "messages"],
    ["guild_id", "day", "user_id"],
    ["messages=messages+excluded.messages"],
  ),
  hourlyMetric: upsert<GuildHourlyMessageRow>(
    "guild_hourly_messages",
    ["guild_id", "day", "hour", "messages", "joins", "leaves"],
    ["guild_id", "day", "hour"],
    ["messages=messages+excluded.messages", "joins=joins+excluded.joins", "leaves=leaves+excluded.leaves"],
  ),
  cleanupChannelStats: write("DELETE FROM guild_daily_channel_stats WHERE day<?"),
  cleanupUserStats: write("DELETE FROM guild_daily_user_stats WHERE day<?"),
  cleanupHourlyStats: write("DELETE FROM guild_hourly_messages WHERE day<?"),
  cleanupDailyStats: write("DELETE FROM guild_daily_metrics WHERE day<?"),
  tempPresets: read<TempPresetRow>("SELECT id,name,trigger_channel_ids_json,category_id,name_template,user_limit,can_rename,can_manage_access,can_close FROM temp_channel_presets WHERE guild_id=? ORDER BY id"),
  tempAll: read<TempChannelRow>("SELECT guild_id,channel_id,owner_id,panel_message_id,config_json FROM temp_channels"),
  tempAllByGuild: read<TempChannelRow>("SELECT guild_id,channel_id,owner_id,panel_message_id,config_json FROM temp_channels WHERE guild_id=?"),
  tempByOwner: read<TempChannelRow>("SELECT guild_id,channel_id,owner_id,panel_message_id,config_json FROM temp_channels WHERE guild_id=? AND owner_id=?"),
  tempOwners: read<{ owner_id: string }>("SELECT owner_id FROM temp_channels WHERE guild_id=?"),
  tempByChannel: read<TempChannelRow>("SELECT guild_id,channel_id,owner_id,panel_message_id,config_json FROM temp_channels WHERE channel_id=?"),
  tempByPanel: read<TempChannelRow>("SELECT guild_id,channel_id,owner_id,panel_message_id,config_json FROM temp_channels WHERE guild_id=? AND panel_message_id=?"),
  tempInsert: write("INSERT INTO temp_channels(guild_id,channel_id,owner_id,panel_message_id,config_json,created_at) VALUES(?,?,?,?,?,?)"),
  tempDelete: write("DELETE FROM temp_channels WHERE channel_id=?"),
  tempUpdateOwner: write("UPDATE temp_channels SET owner_id=? WHERE channel_id=?"),
  tempUpdatePanel: write("UPDATE temp_channels SET panel_message_id=? WHERE channel_id=?"),
  panel: read<SelfRolePanelReadRow>("SELECT role_limit,role_mode,notify_enabled,notify_template FROM self_role_panels WHERE id=? AND guild_id=?"),
  panelOptionEmoji: read<SelfRoleOptionEmojiRow>("SELECT role_id,emoji FROM self_role_options WHERE panel_id=?"),
  panelOptions: read<{ role_id: string; label: string; emoji: string | null; button_color: string }>("SELECT role_id,label,emoji,button_color FROM self_role_options WHERE panel_id=?"),
  panelDelete: write("DELETE FROM self_role_panels WHERE guild_id=? AND channel_id=? AND message_id=?"),
  panelDeleteByChannel: write("DELETE FROM self_role_panels WHERE guild_id=? AND channel_id=?"),
  embedDetach: write("UPDATE embeds SET channel_id=NULL,message_id=NULL,updated_at=? WHERE guild_id=? AND channel_id=? AND message_id=?"),
  embedDetachByChannel: write("UPDATE embeds SET channel_id=NULL,message_id=NULL,updated_at=? WHERE guild_id=? AND channel_id=?"),
  sendingDeleteByMessage: write("DELETE FROM embed_sendings WHERE guild_id=? AND channel_id=? AND message_id=?"),
  sendingDeleteByChannel: write("DELETE FROM embed_sendings WHERE guild_id=? AND channel_id=?"),
  warns: read<WarnRow>("SELECT m.reason,m.created_at FROM moderation_actions m WHERE m.guild_id=? AND m.user_id=? AND m.type='warn' AND NOT EXISTS(SELECT 1 FROM appeals a WHERE a.punishment_id=m.id AND a.status='approved') ORDER BY m.created_at DESC"),
  moderationInsert: write("INSERT INTO moderation_actions(guild_id,user_id,type,reason,created_at) VALUES(?,?,?,?,?)"),
  warnDelete: write("DELETE FROM moderation_actions WHERE guild_id=? AND type='warn' AND (? IS NULL OR user_id=?)"),
  appealDeleteForWarns: write("DELETE FROM appeals WHERE punishment_id IN (SELECT id FROM moderation_actions WHERE guild_id=? AND type='warn' AND (? IS NULL OR user_id=?))"),
  settingsVersions: read<GuildSettingsVersionRow>("SELECT guild_id, version FROM guild_settings_version"),
  settingsVersionBump: write("INSERT INTO guild_settings_version(guild_id, version, updated_at) VALUES(?, 1, ?) ON CONFLICT(guild_id) DO UPDATE SET version=version+1, updated_at=excluded.updated_at"),
  panelReactions: read<ReactionPanelRow>("SELECT p.id,p.role_mode,p.message_id,o.role_id,o.emoji FROM self_role_panels p LEFT JOIN self_role_options o ON o.panel_id=p.id WHERE p.guild_id=? AND p.style='reaction' ORDER BY p.id"),
  messageUpsert: upsert<MessageCacheRow>(
    "message_cache",
    ["message_id", "guild_id", "content", "created_at"],
    ["message_id"],
    ["content=excluded.content"],
  ),
  messageGet: read<MessageContentRow>("SELECT content FROM message_cache WHERE message_id=?"),
  messageDelete: write("DELETE FROM message_cache WHERE message_id=?"),
  messagePrune: write("DELETE FROM message_cache WHERE guild_id=? AND message_id NOT IN (SELECT message_id FROM message_cache WHERE guild_id=? ORDER BY created_at DESC, message_id DESC LIMIT ?)"),
  musicSettings: read<MusicSettingsRow>("SELECT * FROM music_settings WHERE guild_id=?"),
  autoroleSettings: read<AutoroleSettingsRow>("SELECT guild_id, enabled, role_id FROM autorole_settings WHERE guild_id=?"),
  musicSessionUpsert: upsert<MusicSessionRow>(
    "music_sessions",
    ["guild_id", "channel_id", "message_id"],
    ["guild_id"],
  ),
  autoroleUpsert: upsert<AutoroleSettingsRow>(
    "autorole_settings",
    ["guild_id", "enabled", "role_id"],
    ["guild_id"],
  ),
  musicSessionDelete: write("DELETE FROM music_sessions WHERE guild_id=?"),
  musicSessionAll: read<MusicSessionRow>("SELECT guild_id,channel_id,message_id FROM music_sessions"),
  levelSettings: read<LevelSettingsRow>("SELECT * FROM level_settings WHERE guild_id=?"),
  levelSettingsUpsert: upsert<LevelSettingsRow>(
    "level_settings",
    ["guild_id", "enabled", "xp_per_message", "message_cooldown_seconds", "min_message_length", "xp_per_voice_minute", "base_xp", "growth_percent", "ignored_channel_ids_json", "ignored_role_ids_json", "notify_mode", "notify_channel_id"],
    ["guild_id"],
  ),
  levelRow: read<Pick<MemberLevelRow, "xp" | "level" | "messages" | "voice_seconds">>("SELECT xp,level,messages,voice_seconds FROM member_levels WHERE guild_id=? AND user_id=?"),
  levelRowsFor: read<MemberLevelRow>("SELECT * FROM member_levels WHERE guild_id=? AND user_id IN (SELECT value FROM json_each(?))"),
  levelUpsert: upsert<MemberLevelRow>(
    "member_levels",
    ["guild_id", "user_id", "xp", "level", "messages", "voice_seconds"],
    ["guild_id", "user_id"],
    ["xp=xp+excluded.xp", "level=MAX(level,excluded.level)", "messages=messages+excluded.messages", "voice_seconds=voice_seconds+excluded.voice_seconds"],
  ),
  levelRank: read<LevelRankRow>("SELECT COUNT(*)+1 AS rank FROM member_levels WHERE guild_id=? AND xp>?"),
  levelTop: read<LevelTopRow>("SELECT user_id,xp FROM member_levels WHERE guild_id=? ORDER BY xp DESC LIMIT ?"),
  levelRewardsAll: read<LevelReward>("SELECT level,role_id FROM level_rewards WHERE guild_id=? ORDER BY level"),
  levelRewardsDelete: write("DELETE FROM level_rewards WHERE guild_id=?"),
  levelRewardsInsert: write("INSERT INTO level_rewards(guild_id,level,role_id) VALUES(?,?,?)"),
  appealPunishment: read<AppealPunishmentRow>("SELECT guild_id,user_id,type FROM moderation_actions WHERE id=?"),
  appealById: read<AppealRow>("SELECT * FROM appeals WHERE id=? AND guild_id=?"),
  appealExisting: read<AppealExistingRow>("SELECT number,status FROM appeals WHERE punishment_id=?"),
  appealInsert: write("INSERT INTO appeals(guild_id,user_id,punishment_id,type,reason,status,number,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)"),
  appealUpdate: write("UPDATE appeals SET status=?,moderator_comment=?,updated_at=?,reviewed_by=?,reviewed_at=? WHERE id=? AND guild_id=? AND status=?"),
  appealNextNumber: read<AppealCounterRow>("UPDATE guilds SET appeal_counter = appeal_counter + 1 WHERE id = ? RETURNING appeal_counter"),
  eventGet: read<EventRow>("SELECT * FROM events WHERE id=?"),
  eventGetInGuild: read<EventRow>("SELECT * FROM events WHERE id=? AND guild_id=?"),
  eventInsert: write("INSERT INTO events(id,guild_id,channel_id,message_id,series_id,embed_json,buttons_json,scheduled_at,max_participants,registration_enabled,waitlist_enabled,status,event_role_id,reminders_json,recurrence_json,created_at,updated_at,started_at,completed_at,cancelled_at,stats_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"),
  eventUpdate: write("UPDATE events SET channel_id=?,message_id=?,embed_json=?,buttons_json=?,scheduled_at=?,max_participants=?,registration_enabled=?,waitlist_enabled=?,status=?,event_role_id=?,reminders_json=?,recurrence_json=?,updated_at=?,started_at=?,completed_at=?,cancelled_at=?,stats_json=? WHERE id=? AND guild_id=?"),
  eventDelete: write("DELETE FROM events WHERE id=? AND guild_id=?"),
  eventDeleteByGuild: write("DELETE FROM events WHERE guild_id=?"),
  eventUpdateMessage: write("UPDATE events SET message_id=?,updated_at=? WHERE id=?"),
  eventDetachByMessage: write("UPDATE events SET message_id=NULL,updated_at=? WHERE message_id=?"),
  eventCancelByChannel: write("UPDATE events SET status='cancelled',message_id=NULL,cancelled_at=?,updated_at=? WHERE guild_id=? AND channel_id=? AND status IN ('scheduled','live')"),
  eventList: read<EventRow>("SELECT * FROM events WHERE guild_id=? ORDER BY scheduled_at DESC, id DESC"),
  eventListPage: read<EventRow>("SELECT * FROM events WHERE guild_id=? ORDER BY scheduled_at DESC, id DESC LIMIT ? OFFSET ?"),
  eventCount: read<{ total: number }>("SELECT COUNT(*) AS total FROM events WHERE guild_id=?"),
  eventParticipantsByEventIds: read<EventGuildParticipantRow>("SELECT p.event_id AS eventId, p.user_id AS userId, p.joined_at AS joinedAt, p.waitlist FROM event_participants p WHERE p.event_id IN (SELECT value FROM json_each(?)) ORDER BY p.waitlist, p.joined_at"),
  eventsByChannel: read<{ id: string; event_role_id: string | null }>("SELECT id,event_role_id FROM events WHERE guild_id=? AND channel_id=?"),
  eventEmbeds: read<{ embed_json: string }>("SELECT embed_json FROM events WHERE guild_id=?"),
  eventsDueLive: read<EventRow>("SELECT * FROM events WHERE status='scheduled' AND scheduled_at<=?"),
  eventsMissingMessageForGuilds: read<EventRow>("SELECT * FROM events WHERE message_id IS NULL AND status IN ('scheduled','live') AND guild_id IN (SELECT value FROM json_each(?)) ORDER BY scheduled_at LIMIT 50"),
  eventsWithMessageForGuilds: read<EventRow & { message_id: string }>("SELECT * FROM events WHERE message_id IS NOT NULL AND status IN ('scheduled','live') AND guild_id IN (SELECT value FROM json_each(?)) ORDER BY scheduled_at LIMIT 500"),
  eventsOfUserInGuild: read<{ event_id: string }>("SELECT p.event_id FROM event_participants p JOIN events e ON e.id=p.event_id WHERE e.guild_id=? AND p.user_id=?"),
  eventNextInSeries: read<EventRow>("SELECT * FROM events WHERE series_id=? AND status='scheduled' AND id<>? ORDER BY scheduled_at LIMIT 1"),
  eventUpdateFollower: write("UPDATE events SET channel_id=?,embed_json=?,buttons_json=?,scheduled_at=?,max_participants=?,registration_enabled=?,waitlist_enabled=?,event_role_id=?,reminders_json=?,recurrence_json=?,updated_at=? WHERE id=? AND guild_id=? AND status='scheduled'"),
  eventDeleteScheduledSeries: write("DELETE FROM events WHERE series_id=? AND status='scheduled' AND id<>?"),
  eventFlipLive: write("UPDATE events SET status='live',started_at=COALESCE(started_at,?),updated_at=? WHERE id=? AND status='scheduled'"),
  eventsPrune: write("DELETE FROM events WHERE status IN ('completed','cancelled','live') AND COALESCE(started_at, scheduled_at) < ?"),
  participantGet: read<ParticipantRow>("SELECT * FROM event_participants WHERE event_id=? AND user_id=?"),
  participantInsert: write("INSERT INTO event_participants(event_id,user_id,joined_at,waitlist) VALUES(?,?,?,?)"),
  participantDelete: write("DELETE FROM event_participants WHERE event_id=? AND user_id=?"),
  participantPromote: write("UPDATE event_participants SET waitlist=0 WHERE event_id=? AND user_id=? AND waitlist=1"),
  participantsOf: read<ParticipantRow>("SELECT * FROM event_participants WHERE event_id=? ORDER BY waitlist, joined_at"),
  eventCounts: read<EventCounts>("SELECT COALESCE(SUM(waitlist=0),0) AS joined, COALESCE(SUM(waitlist=1),0) AS waitlist FROM event_participants WHERE event_id=?"),
  eventNextWaitlisted: read<EventNextWaitlistedRow>("SELECT user_id FROM event_participants WHERE event_id=? AND waitlist=1 ORDER BY joined_at LIMIT 1"),
  reminderDeleteUnsent: write("DELETE FROM event_reminders WHERE event_id=?"),
  reminderInsert: write("INSERT OR IGNORE INTO event_reminders(event_id,due_at) VALUES(?,?)"),
  reminderClaim: write("UPDATE event_reminders SET sent_at=? WHERE id=? AND sent_at IS NULL"),
  remindersDue: read<ReminderDueRow>("SELECT id,event_id FROM event_reminders WHERE due_at<=? AND sent_at IS NULL"),
  eventParticipantsByGuild: read<EventGuildParticipantRow>("SELECT p.event_id AS eventId, p.user_id AS userId, p.joined_at AS joinedAt, p.waitlist FROM event_participants p JOIN events e ON e.id=p.event_id WHERE e.guild_id=? ORDER BY p.waitlist, p.joined_at"),
  cleanupAudit: write("DELETE FROM dashboard_audit WHERE guild_id=?"),
  dashboardAuditInsert: write("INSERT INTO dashboard_audit(guild_id,user_name,section,summary,created_at,actor_account_id) VALUES(?,?,?,?,?,?)"),
  dashboardAuditPrune: write("DELETE FROM dashboard_audit WHERE guild_id=? AND created_at < (SELECT created_at FROM dashboard_audit WHERE guild_id=? ORDER BY created_at DESC LIMIT 1 OFFSET ?)"),
  cleanupMarkers: read<{ target: string; updated_at: number }>("SELECT target,updated_at FROM cleanup_markers WHERE guild_id=?"),
  cleanupMarkerSet: write("INSERT INTO cleanup_markers(guild_id,target,updated_at) VALUES(?,?,?) ON CONFLICT(guild_id,target) DO UPDATE SET updated_at=excluded.updated_at"),
  cleanupAppeals: write("DELETE FROM appeals WHERE guild_id=?"),
  cleanupAppealCounter: write("UPDATE guilds SET appeal_counter=0 WHERE id=?"),
  cleanupMusic: write("DELETE FROM music_settings WHERE guild_id=?"),
  cleanupLevels: write("DELETE FROM member_levels WHERE guild_id=?"),
  cleanupStatsMetrics: write("DELETE FROM guild_daily_metrics WHERE guild_id=?"),
  cleanupStatsChannelStats: write("DELETE FROM guild_daily_channel_stats WHERE guild_id=?"),
  cleanupStatsUserStats: write("DELETE FROM guild_daily_user_stats WHERE guild_id=?"),
  cleanupStatsHourlyMessages: write("DELETE FROM guild_hourly_messages WHERE guild_id=?"),
  cleanupMessageCache: write("DELETE FROM message_cache WHERE guild_id=?"),
  cleanupGuild: write("DELETE FROM guilds WHERE id=?"),
};

function sqliteErrcode(error: unknown): number | undefined {
  if (!Error.isError(error)) return undefined;
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === "number" ? code : undefined;
}

export function isForeignKeyError(error: unknown): boolean {
  return sqliteErrcode(error) === 787;
}

export function isUniqueConstraintError(error: unknown): boolean {
  const code = sqliteErrcode(error);
  return code === 1555 || code === 2067 || code === 2579;
}

export function aliveGuildIds(): Set<string> {
  return new Set(stmt.guildIds.all().map(row => row.id));
}
export const welcomeQueries = {
  upsert: upsert<Omit<WelcomeSettingsRow, "background_path">>(
    "welcome_settings",
    ["guild_id", "enabled", "channel_id", "message", "image_enabled", "image_config_json", "goodbye_enabled", "goodbye_channel_id", "goodbye_message"],
    ["guild_id"],
  ),
  backgroundUpsert: upsert<WelcomeSettingsRow>(
    "welcome_settings",
    ["guild_id", "enabled", "channel_id", "message", "image_enabled", "image_config_json", "goodbye_enabled", "goodbye_channel_id", "goodbye_message", "background_path"],
    ["guild_id"],
    ["background_path=excluded.background_path", "image_enabled=excluded.image_enabled"],
  ),
  clearBackground: write("UPDATE welcome_settings SET background_path=NULL WHERE guild_id=?"),
};

export const rolesQueries = {
  list: read<RolePanelRowSource>("SELECT p.*,o.role_id,o.label,o.emoji,o.button_color FROM self_role_panels p LEFT JOIN self_role_options o ON o.panel_id=p.id WHERE p.guild_id=? ORDER BY p.updated_at DESC"),
  embedTemplate: read<{ name: string }>("SELECT name FROM embeds WHERE id=? AND guild_id=?"),
  panelGet: read<{ channel_id: string | null; message_id: string | null; title: string; style: string; role_limit: number; role_mode: string; notify_enabled: number; notify_template: string }>("SELECT channel_id,message_id,title,style,role_limit,role_mode,notify_enabled,notify_template FROM self_role_panels WHERE id=? AND guild_id=?"),
  panelByMessage: read<{ id: number }>("SELECT id FROM self_role_panels WHERE guild_id=? AND channel_id=? AND message_id=? LIMIT 1"),
  insert: write("INSERT INTO self_role_panels(guild_id,channel_id,message_id,title,style,role_limit,role_mode,notify_enabled,notify_template,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)"),
  update: write("UPDATE self_role_panels SET channel_id=?,message_id=?,title=?,style=?,role_limit=?,role_mode=?,notify_enabled=?,notify_template=?,updated_at=? WHERE id=? AND guild_id=?"),
  delete: write("DELETE FROM self_role_panels WHERE id=? AND guild_id=?"),
  optionsDelete: write("DELETE FROM self_role_options WHERE panel_id=?"),
  optionInsert: write("INSERT INTO self_role_options(panel_id,role_id,label,emoji,button_color) VALUES(?,?,?,?,?)"),
  forDelete: read<{ channel_id: string; message_id: string; style: string; title: string }>("SELECT p.channel_id,p.message_id,p.style,p.title FROM self_role_panels p WHERE p.id=? AND p.guild_id=?"),
};

export const embedsQueries = {
  list: read<EmbedSource>("SELECT * FROM embeds WHERE guild_id=? ORDER BY updated_at DESC"),
  sendings: read<EmbedSendingSource>("SELECT s.id,s.embed_id,s.channel_id,s.message_id,s.sent_at FROM embed_sendings s WHERE s.guild_id=? ORDER BY s.sent_at DESC LIMIT 50"),
  payloads: read<{ payload_json: string }>("SELECT payload_json FROM embeds WHERE guild_id=?"),
  saveUpdate: write("UPDATE embeds SET name=?,payload_json=?,mode=?,channel_id=COALESCE(NULLIF(?,''),channel_id),message_id=CASE WHEN NULLIF(?,'') IS NOT NULL AND NULLIF(?,'')<>channel_id THEN NULL ELSE message_id END,updated_at=? WHERE id=? AND guild_id=?"),
  saveInsert: write("INSERT INTO embeds(guild_id,name,payload_json,channel_id,mode,updated_at) VALUES(?,?,?,?,?,?)"),
  byId: read<{ channel_id: string | null; message_id: string | null; payload_json: string; name: string; mode: "embed" | "text" }>("SELECT channel_id,message_id,payload_json,name,mode FROM embeds WHERE id=? AND guild_id=?"),
  publishUpdate: write("UPDATE embeds SET name=?,payload_json=?,channel_id=?,message_id=?,mode=?,updated_at=? WHERE id=? AND guild_id=?"),
  publishInsert: write("INSERT INTO embeds(guild_id,name,payload_json,channel_id,message_id,mode,updated_at) VALUES(?,?,?,?,?,?,?)"),
  sendingInsert: write("INSERT INTO embed_sendings(guild_id,embed_id,channel_id,message_id,sent_at) VALUES(?,?,?,?,?)"),
  sendingById: read<{ channel_id: string; message_id: string }>("SELECT channel_id,message_id FROM embed_sendings WHERE id=? AND guild_id=?"),
  sendingsByEmbed: read<{ channel_id: string; message_id: string }>("SELECT channel_id,message_id FROM embed_sendings WHERE guild_id=? AND embed_id=?"),
  sendingByMessage: read<{ id: number; embed_id: number }>("SELECT id,embed_id FROM embed_sendings WHERE guild_id=? AND channel_id=? AND message_id=? LIMIT 1"),
  sendingDelete: write("DELETE FROM embed_sendings WHERE id=? AND guild_id=?"),
  delete: write("DELETE FROM embeds WHERE id=? AND guild_id=?"),
};

const deleteEmbedSendingsStmt = write("DELETE FROM embed_sendings WHERE guild_id=? AND id IN (SELECT value FROM json_each(?))");
export function deleteEmbedSendings(guildId: string, ids: readonly number[]) {
  if (!ids.length) return;
  deleteEmbedSendingsStmt.run(guildId, JSON.stringify(ids));
}

export const statsQueries = {
  daily: read<{ day: string; joins: number; leaves: number; messages: number; moderation: number }>("SELECT day,joins,leaves,messages,moderation FROM guild_daily_metrics WHERE guild_id=? AND day>=? ORDER BY day"),
  hourly: read<{ day: string; hour: number; messages: number; joins: number; leaves: number }>("SELECT day,hour,messages,joins,leaves FROM guild_hourly_messages WHERE guild_id=? AND day>=? ORDER BY day,hour"),
  moderation: read<{ type: string; count: number }>("SELECT type,COUNT(*) AS count FROM moderation_actions WHERE guild_id=? AND created_at>? GROUP BY type ORDER BY count DESC"),
  topChannels: read<{ id: string; messages: number }>("SELECT channel_id AS id,SUM(messages) AS messages FROM guild_daily_channel_stats WHERE guild_id=? AND day>=? GROUP BY channel_id ORDER BY messages DESC LIMIT 5"),
  topUsers: read<{ id: string; messages: number }>("SELECT user_id AS id,SUM(messages) AS messages FROM guild_daily_user_stats WHERE guild_id=? AND day>=? GROUP BY user_id ORDER BY messages DESC LIMIT 5"),
  peakHour: read<{ day: string; hour: number; messages: number }>("SELECT day,hour,messages FROM guild_hourly_messages WHERE guild_id=? AND day>=? ORDER BY messages DESC LIMIT 1"),
};

const auditBase = "SELECT id,user_name,section,summary,created_at FROM dashboard_audit WHERE guild_id=?";
export const auditQueries = {
  list: read<AuditEntrySource>(`${auditBase} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`),
  bySection: read<AuditEntrySource>(`${auditBase} AND section=? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`),
  count: read<{ total: number }>("SELECT COUNT(*) AS total FROM dashboard_audit WHERE guild_id=?"),
  countBySection: read<{ total: number }>("SELECT COUNT(*) AS total FROM dashboard_audit WHERE guild_id=? AND section=?"),
};

export const userPreferencesQueries = {
  get: read<{ theme: string; dm_levels: number; dm_events: number; dm_appeals: number; rank_card: string }>("SELECT theme,dm_levels,dm_events,dm_appeals,rank_card FROM user_preferences WHERE user_id=?"),
  setTheme: write("INSERT INTO user_preferences(user_id,theme,created_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme,updated_at=excluded.updated_at"),
  setNotifications: write("INSERT INTO user_preferences(user_id,dm_levels,dm_events,dm_appeals,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET dm_levels=excluded.dm_levels,dm_events=excluded.dm_events,dm_appeals=excluded.dm_appeals,updated_at=excluded.updated_at"),
  setRankCard: write("INSERT INTO user_preferences(user_id,rank_card,created_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET rank_card=excluded.rank_card,updated_at=excluded.updated_at"),
};

export function dmAllowed(userId: string, kind: "dm_levels" | "dm_events" | "dm_appeals"): boolean {
  const row = userPreferencesQueries.get.get(userId);
  return !row || Boolean(row[kind]);
}

export const profileQueries = {
  levels: read<{ guildId: string; guildName: string; xp: number; level: number; messages: number; voiceSeconds: number; rank: number }>(
    "SELECT m.guild_id AS guildId,g.name AS guildName,m.xp,m.level,m.messages,m.voice_seconds AS voiceSeconds,(SELECT COUNT(*)+1 FROM member_levels m2 WHERE m2.guild_id=m.guild_id AND m2.xp>m.xp) AS rank FROM member_levels m JOIN guilds g ON g.id=m.guild_id WHERE m.user_id=? ORDER BY m.xp DESC LIMIT 20",
  ),
  activity: read<{ guildId: string; guildName: string; messages: number }>(
    "SELECT s.guild_id AS guildId,g.name AS guildName,SUM(s.messages) AS messages FROM guild_daily_user_stats s JOIN guilds g ON g.id=s.guild_id WHERE s.user_id=? GROUP BY s.guild_id ORDER BY messages DESC LIMIT 10",
  ),
  moderation: read<{ id: number; guildId: string; guildName: string; type: string; reason: string | null; createdAt: number }>(
    "SELECT m.id,m.guild_id AS guildId,g.name AS guildName,m.type,m.reason,m.created_at AS createdAt FROM moderation_actions m JOIN guilds g ON g.id=m.guild_id WHERE m.user_id=? ORDER BY m.created_at DESC LIMIT 30",
  ),
  appeals: read<{ id: number; guildId: string; guildName: string; number: number; type: string; status: string; reason: string; moderatorComment: string | null; createdAt: number; updatedAt: number }>(
    "SELECT a.id,a.guild_id AS guildId,g.name AS guildName,a.number,a.type,a.status,a.reason,a.moderator_comment AS moderatorComment,a.created_at AS createdAt,a.updated_at AS updatedAt FROM appeals a JOIN guilds g ON g.id=a.guild_id WHERE a.user_id=? ORDER BY a.created_at DESC LIMIT 30",
  ),
  events: read<{ id: string; guildId: string; guildName: string; embedJson: string; scheduledAt: number; status: string; waitlist: number }>(
    "SELECT e.id,e.guild_id AS guildId,g.name AS guildName,e.embed_json AS embedJson,e.scheduled_at AS scheduledAt,e.status,p.waitlist FROM event_participants p JOIN events e ON e.id=p.event_id JOIN guilds g ON g.id=e.guild_id WHERE p.user_id=? ORDER BY e.scheduled_at DESC LIMIT 20",
  ),
};

export const adminQueries = {
  activity7d: read<{ m: number; mod: number }>("SELECT COALESCE(SUM(messages),0) AS m, COALESCE(SUM(moderation),0) AS mod FROM guild_daily_metrics WHERE day>=?"),
  guilds: read<{ id: string; name: string; messages: number; panels: number; events: number }>(`
    SELECT g.id, g.name,
      COALESCE((SELECT SUM(m.messages) FROM guild_daily_metrics m WHERE m.guild_id=g.id), 0) AS messages,
      (SELECT COUNT(*) FROM self_role_panels p WHERE p.guild_id=g.id) AS panels,
      (SELECT COUNT(*) FROM events e WHERE e.guild_id=g.id) AS events
    FROM guilds g ORDER BY g.name`),
};

export const loggingQueries = {
  upsert: upsert<LoggingSettingsRow>(
    "logging_settings",
    ["guild_id", "channel_id", "categories_json"],
    ["guild_id"],
  ),
};

export const langQueries = {
  get: read<{ lang: string }>("SELECT lang FROM guilds WHERE id=?"),
  update: write("UPDATE guilds SET lang=? WHERE id=? AND lang<>?"),
};

export const musicQueries = {
  upsert: upsert<MusicSettingsRow>(
    "music_settings",
    ["guild_id", "command_channel_id", "voice_channel_ids_json", "allowed_role_ids_json", "leave_after_seconds", "playlists_enabled", "playlist_role_ids_json"],
    ["guild_id"],
  ),
};

export const tempchannelQueries = {
  delete: write("DELETE FROM temp_channel_presets WHERE guild_id=?"),
  insert: write("INSERT INTO temp_channel_presets(guild_id,name,trigger_channel_ids_json,category_id,name_template,user_limit,can_rename,can_manage_access,can_close) VALUES(?,?,?,?,?,?,?,?,?)"),
};

let discordAccountStmt: ReadStatement<{ id: string; accountId: string }> | null = null;
export function discordAccountOf(userId: string) {
  discordAccountStmt ??= read<{ id: string; accountId: string }>("SELECT id, accountId FROM account WHERE userId=? AND providerId='discord'");
  return discordAccountStmt.get(userId);
}
