import { read, write } from "./typed.ts";
import { logger } from "../lib/logger.ts";
import { safeJson } from "../lib/json.ts";
import { parseConfig, parseSettingsInput, RULES, type AutomodEvent, type AutomodSettings, type Engine, type Rule, type RuleInput, type RuleKind, type SyncState, defaultSettings } from "../lib/automod/rules.ts";

type RuleRow = {
  id: number;
  guild_id: string;
  engine: Engine;
  kind: string;
  enabled: number;
  config_json: string;
  punishment: Rule["punishment"];
  timeout_seconds: number;
  escalation: number;
  external_id: string | null;
  sync_state: SyncState;
  sync_error: string | null;
  updated_at: number;
};

type SettingsRow = {
  guild_id: string;
  enabled: number;
  exempt_role_ids_json: string;
  exempt_channel_ids_json: string;
  trap_channel_id: string | null;
  alert_channel_id: string | null;
  exempt_moderators: number;
  updated_at: number;
};

type EventRow = {
  id: number;
  engine: Engine;
  rule_kind: string;
  user_id: string;
  channel_id: string | null;
  message_id: string | null;
  action: string;
  matched_keyword: string | null;
  detail: string | null;
  created_at: number;
};

const RULE_COLUMNS = "id,guild_id,engine,kind,enabled,config_json,punishment,timeout_seconds,escalation,external_id,sync_state,sync_error,updated_at";
const rulesAll = read<RuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? ORDER BY engine,kind`);
const rulesBot = read<RuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? AND engine='bot' AND enabled=1 ORDER BY kind`);
const rulesNative = read<RuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? AND engine='discord' ORDER BY kind`);
const ruleGet = read<RuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? AND engine=? AND kind=?`);
const ruleByExternal = read<RuleRow>(`SELECT ${RULE_COLUMNS} FROM automod_rules WHERE guild_id=? AND external_id=? LIMIT 1`);
const settingsGet = read<SettingsRow>("SELECT * FROM guild_security_settings WHERE guild_id=? LIMIT 1");
const settingsUpsert = write(`
INSERT INTO guild_security_settings(guild_id,enabled,exempt_role_ids_json,exempt_channel_ids_json,trap_channel_id,alert_channel_id,exempt_moderators,updated_at)
VALUES(?,?,?,?,?,?,?,?)
ON CONFLICT(guild_id) DO UPDATE SET
  enabled=excluded.enabled,
  exempt_role_ids_json=excluded.exempt_role_ids_json,
  exempt_channel_ids_json=excluded.exempt_channel_ids_json,
  trap_channel_id=excluded.trap_channel_id,
  alert_channel_id=excluded.alert_channel_id,
  exempt_moderators=excluded.exempt_moderators,
  updated_at=excluded.updated_at
`);
const ruleUpsert = write(`
INSERT INTO automod_rules(guild_id,engine,kind,enabled,config_json,punishment,timeout_seconds,escalation,external_id,sync_state,sync_error,synced_at,updated_at)
VALUES(?,?,?,?,?,?,?,?,NULL,?,NULL,NULL,?)
ON CONFLICT(guild_id,engine,kind) DO UPDATE SET
  enabled=excluded.enabled,
  config_json=excluded.config_json,
  punishment=excluded.punishment,
  timeout_seconds=excluded.timeout_seconds,
  escalation=excluded.escalation,
  sync_state=excluded.sync_state,
  sync_error=NULL,
  synced_at=NULL,
  updated_at=excluded.updated_at
`);
const ruleSynced = write("UPDATE automod_rules SET external_id=?,sync_state='synced',sync_error=NULL,synced_at=?,updated_at=updated_at WHERE guild_id=? AND engine='discord' AND kind=?");
const ruleSyncError = write("UPDATE automod_rules SET sync_state='error',sync_error=?,updated_at=updated_at WHERE guild_id=? AND engine='discord' AND kind=?");
const rulePending = write("UPDATE automod_rules SET sync_state='pending',sync_error=NULL,updated_at=updated_at WHERE guild_id=? AND engine='discord' AND kind=?");
const rulesPending = write("UPDATE automod_rules SET sync_state='pending',sync_error=NULL,updated_at=updated_at WHERE guild_id=? AND engine='discord'");
const pendingGuilds = read<{ guild_id: string }>("SELECT DISTINCT guild_id FROM automod_rules WHERE engine='discord' AND sync_state='pending'");
const retryGuilds = read<{ guild_id: string }>("SELECT DISTINCT guild_id FROM automod_rules WHERE engine='discord' AND sync_state='error'");
const eventInsert = write("INSERT INTO automod_events(guild_id,engine,rule_kind,user_id,channel_id,message_id,action,matched_keyword,detail,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)");
const eventsRecent = read<EventRow>("SELECT id,engine,rule_kind,user_id,channel_id,message_id,action,matched_keyword,detail,created_at FROM automod_events WHERE guild_id=? ORDER BY created_at DESC,id DESC LIMIT ?");
const eventsRecentCount = read<{ count: number }>("SELECT COUNT(*) AS count FROM automod_events WHERE guild_id=? AND user_id=? AND created_at>? AND action IN ('warn','timeout','kick','ban')");
const punishmentRecent = read<{ id: number }>("SELECT id FROM moderation_actions WHERE guild_id=? AND user_id=? AND type=? AND created_at>? ORDER BY id DESC LIMIT 1");
const eventsPrune = write("DELETE FROM automod_events WHERE created_at < ?");

function parseSettings(row: SettingsRow | undefined): AutomodSettings {
  if (!row) return defaultSettings();
  const parsed = parseSettingsInput({
    enabled: Boolean(row.enabled),
    exemptRoleIds: safeJson<unknown>(row.exempt_role_ids_json, []),
    exemptChannelIds: safeJson<unknown>(row.exempt_channel_ids_json, []),
    trapChannelId: row.trap_channel_id,
    alertChannelId: row.alert_channel_id,
    exemptModerators: Boolean(row.exempt_moderators),
  });
  if (!parsed.ok) {
    logger.warn("[AUTOMOD] Некорректные общие настройки, использую дефолт", parsed.error);
    return defaultSettings();
  }
  return parsed.value;
}

function toRule(row: RuleRow): Rule | null {
  const kind = row.kind as RuleKind;
  if (!(kind in RULES) || RULES[kind].engine !== row.engine) {
    logger.warn("[AUTOMOD] Неизвестное правило — пропускаю", row.guild_id, row.engine, row.kind);
    return null;
  }
  const parsed = parseConfig(kind, safeJson<unknown>(row.config_json, {}));
  if (!parsed.ok) {
    logger.warn("[AUTOMOD] Некорректная конфигурация правила — пропускаю", row.guild_id, kind, parsed.error);
    return null;
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    engine: row.engine,
    kind,
    enabled: Boolean(row.enabled),
    config: parsed.value,
    punishment: row.punishment,
    timeoutSeconds: row.timeout_seconds,
    escalation: Boolean(row.escalation),
    externalId: row.external_id,
    syncState: row.sync_state,
    syncError: row.sync_error,
    updatedAt: row.updated_at,
  } as Rule;
}

export function getAutomodSettings(guildId: string): AutomodSettings {
  return parseSettings(settingsGet.get(guildId));
}

export function saveAutomodSettings(guildId: string, settings: AutomodSettings): void {
  settingsUpsert.run(
    guildId,
    settings.enabled ? 1 : 0,
    JSON.stringify(settings.exemptRoleIds),
    JSON.stringify(settings.exemptChannelIds),
    settings.trapChannelId,
    settings.alertChannelId,
    settings.exemptModerators ? 1 : 0,
    Date.now(),
  );
}

export function getAutomodRules(guildId: string): Rule[] {
  return rulesAll.all(guildId).map(toRule).filter((rule): rule is Rule => rule !== null);
}

export function getEnabledBotRules(guildId: string): Rule[] {
  return rulesBot.all(guildId).map(toRule).filter((rule): rule is Rule => rule !== null);
}

export function getNativeRules(guildId: string): Rule[] {
  return rulesNative.all(guildId).map(toRule).filter((rule): rule is Rule => rule !== null);
}

export function getAutomodRule(guildId: string, engine: Engine, kind: RuleKind): Rule | null {
  const row = ruleGet.get(guildId, engine, kind);
  return row ? toRule(row) : null;
}

export function getNativeRuleByExternalId(guildId: string, externalId: string): Rule | null {
  const row = ruleByExternal.get(guildId, externalId);
  return row ? toRule(row) : null;
}

export function saveAutomodRule(guildId: string, input: RuleInput): void {
  const syncState: SyncState = input.engine === "discord" ? "pending" : "synced";
  ruleUpsert.run(guildId, input.engine, input.kind, input.enabled ? 1 : 0, JSON.stringify(input.config), input.punishment, input.timeoutSeconds, input.escalation ? 1 : 0, syncState, Date.now());
}

export function markNativeSynced(guildId: string, kind: RuleKind, externalId: string | null): void {
  ruleSynced.run(externalId, Date.now(), guildId, kind);
}

export function markNativeSyncError(guildId: string, kind: RuleKind, error: string): void {
  ruleSyncError.run(error.slice(0, 500), guildId, kind);
}

export function markNativePending(guildId: string, kind: RuleKind): void {
  rulePending.run(guildId, kind);
}

export function markAllNativePending(guildId: string): void {
  rulesPending.run(guildId);
}

export function pendingNativeGuildIds(): string[] {
  return pendingGuilds.all().map(row => row.guild_id);
}

export function retryNativeGuildIds(): string[] {
  return retryGuilds.all().map(row => row.guild_id);
}

export function recordAutomodEvent(input: Omit<AutomodEvent, "id"> & { guildId: string }): void {
  eventInsert.run(input.guildId, input.engine, input.ruleKind, input.userId, input.channelId, input.messageId, input.action, input.matchedKeyword, input.detail, input.createdAt);
}

export function recentAutomodEvents(guildId: string, limit = 20): AutomodEvent[] {
  return eventsRecent.all(guildId, Math.min(100, Math.max(1, limit))).map(row => ({
    id: row.id,
    engine: row.engine,
    ruleKind: row.rule_kind,
    userId: row.user_id,
    channelId: row.channel_id,
    messageId: row.message_id,
    action: row.action,
    matchedKeyword: row.matched_keyword,
    detail: row.detail,
    createdAt: row.created_at,
  }));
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
