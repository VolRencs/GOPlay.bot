DROP TABLE IF EXISTS automod_rules;
DROP TABLE IF EXISTS guild_security_settings;

CREATE TABLE guild_security_settings (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  exempt_role_ids_json TEXT NOT NULL DEFAULT '[]',
  exempt_channel_ids_json TEXT NOT NULL DEFAULT '[]',
  trap_channel_id TEXT,
  alert_channel_id TEXT,
  exempt_moderators INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE automod_rules (
  id INTEGER PRIMARY KEY,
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
  synced_at INTEGER,
  updated_at INTEGER NOT NULL,
  UNIQUE(guild_id, engine, kind)
);

CREATE INDEX idx_automod_rules_guild_engine ON automod_rules(guild_id, engine, sync_state);
CREATE INDEX idx_automod_rules_external ON automod_rules(guild_id, external_id);

CREATE TABLE automod_events (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,
  rule_kind TEXT NOT NULL,
  user_id TEXT NOT NULL,
  channel_id TEXT,
  message_id TEXT,
  action TEXT NOT NULL,
  matched_keyword TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_automod_events_guild_created ON automod_events(guild_id, created_at DESC);
CREATE INDEX idx_automod_events_guild_user ON automod_events(guild_id, user_id, created_at DESC);
CREATE INDEX idx_automod_events_message ON automod_events(guild_id, message_id);
