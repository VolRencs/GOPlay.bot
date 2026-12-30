-- Baseline schema for fresh databases. The live database is changed in place;
-- keep this file in sync and do not add new migration files.

CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  appeal_counter INTEGER NOT NULL DEFAULT 0,
  lang TEXT NOT NULL DEFAULT 'ru'
);

CREATE TABLE IF NOT EXISTS guild_settings_version (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY,
  theme TEXT NOT NULL DEFAULT 'newyear' CHECK (theme IN ('base','newyear','halloween')),
  dm_levels INTEGER NOT NULL DEFAULT 1,
  dm_events INTEGER NOT NULL DEFAULT 1,
  dm_appeals INTEGER NOT NULL DEFAULT 1,
  rank_card TEXT NOT NULL DEFAULT 'classic',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS welcome_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  channel_id TEXT,
  message TEXT NOT NULL DEFAULT 'Welcome {user}!',
  image_enabled INTEGER NOT NULL DEFAULT 0,
  background_path TEXT,
  image_config_json TEXT NOT NULL DEFAULT '{}',
  goodbye_enabled INTEGER NOT NULL DEFAULT 0,
  goodbye_channel_id TEXT,
  goodbye_message TEXT NOT NULL DEFAULT 'До встречи, {username}!'
);

CREATE TABLE IF NOT EXISTS self_role_panels (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT,
  message_id TEXT,
  title TEXT NOT NULL,
  style TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  role_limit INTEGER NOT NULL DEFAULT 0,
  role_mode TEXT NOT NULL DEFAULT 'toggle',
  notify_enabled INTEGER NOT NULL DEFAULT 1,
  notify_template TEXT NOT NULL DEFAULT '✅ Added **{role}**'
);

CREATE TABLE IF NOT EXISTS self_role_options (
  panel_id INTEGER NOT NULL REFERENCES self_role_panels(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL,
  label TEXT NOT NULL,
  emoji TEXT,
  button_color TEXT NOT NULL DEFAULT 'primary',
  UNIQUE(panel_id, role_id)
);

CREATE TABLE IF NOT EXISTS autorole_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  role_id TEXT
);

CREATE TABLE IF NOT EXISTS embeds (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  channel_id TEXT,
  message_id TEXT,
  mode TEXT NOT NULL DEFAULT 'embed'
);

CREATE TABLE IF NOT EXISTS embed_sendings (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  embed_id INTEGER NOT NULL REFERENCES embeds(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  reason TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS logging_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT,
  categories_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS guild_daily_metrics (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  joins INTEGER NOT NULL DEFAULT 0,
  leaves INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0,
  moderation INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, day)
);

CREATE TABLE IF NOT EXISTS guild_daily_channel_stats (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  messages INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, day, channel_id)
);

CREATE TABLE IF NOT EXISTS guild_daily_user_stats (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  user_id TEXT NOT NULL,
  messages INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, day, user_id)
);

CREATE TABLE IF NOT EXISTS guild_hourly_messages (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  hour INTEGER NOT NULL,
  messages INTEGER NOT NULL DEFAULT 0,
  joins INTEGER NOT NULL DEFAULT 0,
  leaves INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, day, hour)
);

CREATE TABLE IF NOT EXISTS dashboard_audit (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  section TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  actor_account_id TEXT
);

CREATE TABLE IF NOT EXISTS message_cache (
  message_id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS temp_channel_presets (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  trigger_channel_ids_json TEXT NOT NULL DEFAULT '[]',
  category_id TEXT,
  name_template TEXT NOT NULL DEFAULT '🔊 {username}''s room',
  user_limit INTEGER NOT NULL DEFAULT 0,
  can_rename INTEGER NOT NULL DEFAULT 1,
  can_manage_access INTEGER NOT NULL DEFAULT 1,
  can_close INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS temp_channels (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  panel_message_id TEXT,
  created_at INTEGER NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS music_settings (
  guild_id TEXT PRIMARY KEY,
  command_channel_id TEXT,
  voice_channel_ids_json TEXT NOT NULL DEFAULT '[]',
  allowed_role_ids_json TEXT NOT NULL DEFAULT '[]',
  leave_after_seconds INTEGER NOT NULL DEFAULT 300,
  playlists_enabled INTEGER NOT NULL DEFAULT 1,
  playlist_role_ids_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS music_sessions (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS level_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  xp_per_message INTEGER NOT NULL DEFAULT 10,
  message_cooldown_seconds INTEGER NOT NULL DEFAULT 60,
  min_message_length INTEGER NOT NULL DEFAULT 0,
  xp_per_voice_minute INTEGER NOT NULL DEFAULT 5,
  base_xp INTEGER NOT NULL DEFAULT 100,
  growth_percent INTEGER NOT NULL DEFAULT 15,
  ignored_channel_ids_json TEXT NOT NULL DEFAULT '[]',
  ignored_role_ids_json TEXT NOT NULL DEFAULT '[]',
  notify_mode TEXT NOT NULL DEFAULT 'channel',
  notify_channel_id TEXT
);

CREATE TABLE IF NOT EXISTS member_levels (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0,
  voice_seconds INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, user_id)
);

CREATE TABLE IF NOT EXISTS level_rewards (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  level INTEGER NOT NULL,
  role_id TEXT NOT NULL,
  PRIMARY KEY (guild_id, level)
);

CREATE TABLE IF NOT EXISTS appeals (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  punishment_id INTEGER NOT NULL REFERENCES moderation_actions(id),
  type TEXT NOT NULL,
  reason TEXT NOT NULL,
  moderator_comment TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewing','approved','rejected','closed','declined')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  reviewed_by TEXT,
  reviewed_at INTEGER,
  number INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT,
  series_id TEXT,
  embed_json TEXT NOT NULL DEFAULT '{}',
  buttons_json TEXT NOT NULL DEFAULT '[]',
  scheduled_at INTEGER NOT NULL,
  max_participants INTEGER NOT NULL DEFAULT 0,
  registration_enabled INTEGER NOT NULL DEFAULT 1,
  waitlist_enabled INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'scheduled',
  event_role_id TEXT,
  reminders_json TEXT NOT NULL DEFAULT '[]',
  recurrence_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  started_at INTEGER,
  completed_at INTEGER,
  cancelled_at INTEGER,
  stats_json TEXT
);

CREATE TABLE IF NOT EXISTS event_participants (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  waitlist INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS event_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  due_at INTEGER NOT NULL,
  sent_at INTEGER,
  UNIQUE (event_id, due_at)
);

CREATE INDEX IF NOT EXISTS idx_panels_guild ON self_role_panels(guild_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_panels_message_unique
  ON self_role_panels(guild_id, channel_id, message_id)
  WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_actions_guild ON moderation_actions(guild_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_embed_sendings_guild ON embed_sendings(guild_id, embed_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_temp_presets_guild ON temp_channel_presets(guild_id);
CREATE INDEX IF NOT EXISTS idx_dashboard_audit_guild ON dashboard_audit(guild_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_actions_user ON moderation_actions(guild_id, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_appeals_guild ON appeals(guild_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_appeals_user ON appeals(guild_id, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_embeds_message ON embeds(guild_id, channel_id, message_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_appeals_number ON appeals(guild_id, number);
CREATE INDEX IF NOT EXISTS idx_message_cache_guild_created ON message_cache(guild_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_series ON events(series_id);
CREATE INDEX IF NOT EXISTS idx_event_participants_waitlist ON event_participants(event_id, waitlist, joined_at);
CREATE INDEX IF NOT EXISTS idx_event_reminders_due ON event_reminders(due_at, sent_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_temp_channels_guild_owner ON temp_channels(guild_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_events_scheduled ON events(scheduled_at) WHERE status = 'scheduled';
CREATE UNIQUE INDEX IF NOT EXISTS idx_appeals_punishment_unique ON appeals(punishment_id);
CREATE INDEX IF NOT EXISTS idx_events_message ON events(message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_daily_metrics_day ON guild_daily_metrics(day);
CREATE INDEX IF NOT EXISTS idx_channel_stats_day ON guild_daily_channel_stats(day);
CREATE INDEX IF NOT EXISTS idx_user_stats_day ON guild_daily_user_stats(day);
CREATE INDEX IF NOT EXISTS idx_hourly_day ON guild_hourly_messages(day);
CREATE INDEX IF NOT EXISTS idx_actions_created ON moderation_actions(created_at);
CREATE INDEX IF NOT EXISTS idx_appeals_reviewer ON appeals(guild_id, reviewed_by);
CREATE INDEX IF NOT EXISTS idx_member_levels_rank ON member_levels(guild_id, xp DESC);

CREATE TABLE IF NOT EXISTS guild_security_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  exempt_role_ids_json TEXT NOT NULL DEFAULT '[]',
  exempt_channel_ids_json TEXT NOT NULL DEFAULT '[]',
  trap_channel_id TEXT,
  alert_channel_id TEXT
);

CREATE TABLE IF NOT EXISTS automod_rules (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  engine TEXT NOT NULL CHECK(engine IN ('discord','bot')),
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL DEFAULT '{}',
  punishment TEXT NOT NULL DEFAULT 'none' CHECK(punishment IN ('none','warn','timeout','kick','ban')),
  timeout_seconds INTEGER NOT NULL DEFAULT 300,
  escalation INTEGER NOT NULL DEFAULT 0,
  external_id TEXT,
  sync_state TEXT NOT NULL DEFAULT 'pending' CHECK(sync_state IN ('pending','synced','error')),
  sync_error TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE(guild_id, engine, kind)
);

CREATE TABLE IF NOT EXISTS automod_events (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,
  rule_kind TEXT NOT NULL,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cleanup_markers (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  target TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, target)
);

CREATE INDEX IF NOT EXISTS idx_events_guild_scheduled ON events(guild_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_dashboard_audit_section ON dashboard_audit(guild_id, section, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_appeals_status ON appeals(guild_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_embed_sendings_message ON embed_sendings(guild_id, channel_id, message_id);
CREATE INDEX IF NOT EXISTS idx_event_participants_user ON event_participants(user_id, event_id);
CREATE INDEX IF NOT EXISTS idx_automod_rules_guild_engine ON automod_rules(guild_id, engine, sync_state);
CREATE INDEX IF NOT EXISTS idx_automod_rules_external ON automod_rules(guild_id, external_id);
CREATE INDEX IF NOT EXISTS idx_automod_events_guild_user ON automod_events(guild_id, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_automod_events_created ON automod_events(created_at);

CREATE TABLE IF NOT EXISTS achievement_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  notify_enabled INTEGER NOT NULL DEFAULT 0,
  notify_channel_id TEXT
);

CREATE TABLE IF NOT EXISTS guild_achievement_overrides (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  series_key TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (guild_id, series_key)
);

CREATE TABLE IF NOT EXISTS member_achievement_counters (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, user_id, metric)
);

CREATE TABLE IF NOT EXISTS member_achievements (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  series_key TEXT NOT NULL,
  tier INTEGER NOT NULL,
  unlocked_at INTEGER NOT NULL,
  announced_at INTEGER,
  PRIMARY KEY (guild_id, user_id, series_key, tier)
);

CREATE TABLE IF NOT EXISTS user_unlocked_cards (
  user_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, card_id)
);

CREATE INDEX IF NOT EXISTS idx_member_achievements_guild ON member_achievements(guild_id, unlocked_at);
CREATE INDEX IF NOT EXISTS idx_member_achievements_pending ON member_achievements(announced_at) WHERE announced_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_member_achievements_user ON member_achievements(user_id, series_key, tier);
CREATE INDEX IF NOT EXISTS idx_member_counters_user ON member_achievement_counters(user_id, guild_id);
