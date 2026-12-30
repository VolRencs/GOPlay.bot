import { read, write } from "./database.ts";

export type AutomodRuleRow = {
  guild_id: string;
  engine: string;
  kind: string;
  enabled: number;
  config_json: string;
  punishment: string;
  timeout_seconds: number;
  escalation: number;
  external_id: string | null;
  sync_state: string;
  sync_error: string | null;
  updated_at: number;
};

export type AutomodSettingsRow = {
  guild_id: string;
  exempt_role_ids_json: string;
  exempt_channel_ids_json: string;
  trap_channel_id: string | null;
  alert_channel_id: string | null;
};

export type AutomodEventInput = {
  guildId: string;
  engine: string;
  ruleKind: string;
  userId: string;
  action: string;
  createdAt: number;
};

const RULE_COLUMNS = "guild_id,engine,kind,enabled,config_json,punishment,timeout_seconds,escalation,external_id,sync_state,sync_error,updated_at";
const rulesAll = read<AutomodRuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? ORDER BY engine,kind`);
const rulesBot = read<AutomodRuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? AND engine='bot' AND enabled=1 ORDER BY kind`);
const rulesNative = read<AutomodRuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? AND engine='discord' ORDER BY kind`);
const ruleGet = read<AutomodRuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? AND engine=? AND kind=?`);
const ruleByExternal = read<AutomodRuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? AND external_id=? LIMIT 1`);
const settingsGet = read<AutomodSettingsRow>("SELECT * FROM guild_security_settings WHERE guild_id=? LIMIT 1");
const settingsUpsert = write(`
INSERT INTO guild_security_settings(guild_id,exempt_role_ids_json,exempt_channel_ids_json,trap_channel_id,alert_channel_id)
VALUES(?,?,?,?,?)
ON CONFLICT(guild_id) DO UPDATE SET
  exempt_role_ids_json=excluded.exempt_role_ids_json,
  exempt_channel_ids_json=excluded.exempt_channel_ids_json,
  trap_channel_id=excluded.trap_channel_id,
  alert_channel_id=excluded.alert_channel_id
`);
const ruleUpsert = write(`
INSERT INTO automod_rules(guild_id,engine,kind,enabled,config_json,punishment,timeout_seconds,escalation,external_id,sync_state,sync_error,updated_at)
VALUES(?,?,?,?,?,?,?,?,NULL,?,NULL,?)
ON CONFLICT(guild_id,engine,kind) DO UPDATE SET
  enabled=excluded.enabled,
  config_json=excluded.config_json,
  punishment=excluded.punishment,
  timeout_seconds=excluded.timeout_seconds,
  escalation=excluded.escalation,
  sync_state=excluded.sync_state,
  sync_error=NULL,
  updated_at=MAX(updated_at + 1, excluded.updated_at)
`);
const ruleSynced = write("UPDATE automod_rules SET external_id=?,sync_state='synced',sync_error=NULL,updated_at=updated_at WHERE guild_id=? AND engine='discord' AND kind=? AND updated_at=?");
const ruleSyncError = write("UPDATE automod_rules SET sync_state='error',sync_error=?,updated_at=updated_at WHERE guild_id=? AND engine='discord' AND kind=? AND updated_at=?");
const rulePending = write("UPDATE automod_rules SET sync_state='pending',sync_error=NULL,updated_at=MAX(updated_at + 1, ?) WHERE guild_id=? AND engine='discord' AND kind=?");
const rulesPending = write("UPDATE automod_rules SET sync_state='pending',sync_error=NULL,updated_at=MAX(updated_at + 1, ?) WHERE guild_id=? AND engine='discord'");
const pendingGuilds = read<{ guild_id: string }>("SELECT DISTINCT guild_id FROM automod_rules WHERE engine='discord' AND sync_state='pending'");
const errorGuilds = read<{ guild_id: string; sync_error: string | null }>("SELECT DISTINCT guild_id,sync_error FROM automod_rules WHERE engine='discord' AND sync_state='error'");
const eventInsert = write("INSERT INTO automod_events(guild_id,engine,rule_kind,user_id,action,created_at) VALUES(?,?,?,?,?,?)");
const eventsRecentCount = read<{ count: number }>("SELECT COUNT(*) AS count FROM automod_events WHERE guild_id=? AND user_id=? AND created_at>? AND action IN ('warn','timeout','kick','ban')");
const punishmentRecent = read<{ id: number }>("SELECT id FROM moderation_actions WHERE guild_id=? AND user_id=? AND type=? AND created_at>? ORDER BY id DESC LIMIT 1");
const eventsPrune = write("DELETE FROM automod_events WHERE created_at < ?");

export function getAutomodSettingsRow(guildId: string): AutomodSettingsRow | undefined {
  return settingsGet.get(guildId);
}

export function saveAutomodSettingsRow(row: AutomodSettingsRow): void {
  settingsUpsert.run(row.guild_id, row.exempt_role_ids_json, row.exempt_channel_ids_json, row.trap_channel_id, row.alert_channel_id);
}

export function automodRuleRows(guildId: string): AutomodRuleRow[] {
  return rulesAll.all(guildId);
}

export function automodBotRuleRows(guildId: string): AutomodRuleRow[] {
  return rulesBot.all(guildId);
}

export function automodNativeRuleRows(guildId: string): AutomodRuleRow[] {
  return rulesNative.all(guildId);
}

export function automodRuleRow(guildId: string, engine: string, kind: string): AutomodRuleRow | undefined {
  return ruleGet.get(guildId, engine, kind);
}

export function automodRuleByExternalId(guildId: string, externalId: string): AutomodRuleRow | undefined {
  return ruleByExternal.get(guildId, externalId);
}

export function saveAutomodRuleRow(row: AutomodRuleRow): void {
  ruleUpsert.run(
    row.guild_id, row.engine, row.kind, row.enabled, row.config_json, row.punishment,
    row.timeout_seconds, row.escalation, row.sync_state, row.updated_at,
  );
}

export function markNativeSynced(guildId: string, kind: string, externalId: string | null, expectedUpdatedAt: number): void {
  ruleSynced.run(externalId, guildId, kind, expectedUpdatedAt);
}

export function markNativeSyncError(guildId: string, kind: string, error: string, expectedUpdatedAt: number): void {
  ruleSyncError.run(error.slice(0, 500), guildId, kind, expectedUpdatedAt);
}

export function markNativePending(guildId: string, kind: string): void {
  rulePending.run(Date.now(), guildId, kind);
}

export function markAllNativePending(guildId: string): number {
  return Number(rulesPending.run(Date.now(), guildId).changes);
}

export function pendingNativeGuildIds(): string[] {
  return pendingGuilds.all().map(row => row.guild_id);
}

export function errorNativeGuilds(): { guild_id: string; sync_error: string | null }[] {
  return errorGuilds.all();
}

export function recordAutomodEvent(input: AutomodEventInput): void {
  eventInsert.run(input.guildId, input.engine, input.ruleKind, input.userId, input.action, input.createdAt);
}

export function countRecentAutomodPunishments(guildId: string, userId: string, since: number): number {
  return eventsRecentCount.get(guildId, userId, since)?.count ?? 0;
}

export function hasRecentPunishment(guildId: string, userId: string, type: string, since: number): number | null {
  return punishmentRecent.get(guildId, userId, type, since)?.id ?? null;
}

export function pruneAutomodEvents(cutoff: number): void {
  eventsPrune.run(cutoff);
}
