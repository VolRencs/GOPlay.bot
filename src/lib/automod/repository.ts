import { logger } from "../logger.ts";
import { safeJson } from "../json.ts";
import {
  automodBotRuleRows, automodNativeRuleRows, automodRuleByExternalId, automodRuleRow, automodRuleRows,
  errorNativeGuilds, getAutomodSettingsRow, markAllNativePending, markNativePending, markNativeSyncError,
  markNativeSynced, pendingNativeGuildIds, saveAutomodRuleRow, saveAutomodSettingsRow,
  type AutomodRuleRow, type AutomodSettingsRow,
} from "../../db/automod.ts";
import { MENTION_SPAM_ERROR_PREFIX } from "./native.ts";
import { parseConfig, parseSettingsInput, RULES, defaultSettings } from "./rules.ts";
import type { AutomodSettings, Engine, Rule, RuleInput, RuleKind, SyncState } from "./types.ts";

function parseSettings(row: AutomodSettingsRow | undefined): AutomodSettings {
  if (!row) return defaultSettings();
  const parsed = parseSettingsInput({
    exemptRoleIds: safeJson<unknown>(row.exempt_role_ids_json, []),
    exemptChannelIds: safeJson<unknown>(row.exempt_channel_ids_json, []),
    trapChannelId: row.trap_channel_id,
    alertChannelId: row.alert_channel_id,
  });
  if (!parsed.ok) {
    logger.warn("[AUTOMOD] Некорректные общие настройки, использую дефолт", parsed.error);
    return defaultSettings();
  }
  return parsed.value;
}

function toRule(row: AutomodRuleRow): Rule | null {
  const kind = row.kind as RuleKind;
  if (!Object.hasOwn(RULES, kind) || RULES[kind].engine !== row.engine) {
    logger.warn("[AUTOMOD] Неизвестное правило — пропускаю", row.guild_id, row.engine, row.kind);
    return null;
  }
  const parsed = parseConfig(kind, safeJson<unknown>(row.config_json, {}));
  if (!parsed.ok) {
    logger.warn("[AUTOMOD] Некорректная конфигурация правила — пропускаю", row.guild_id, kind, parsed.error);
    return null;
  }
  return {
    engine: row.engine as Engine,
    kind,
    enabled: Boolean(row.enabled),
    config: parsed.value,
    punishment: row.punishment as Rule["punishment"],
    timeoutSeconds: row.timeout_seconds,
    escalation: Boolean(row.escalation),
    externalId: row.external_id,
    syncState: row.sync_state as SyncState,
    syncError: row.sync_error,
    updatedAt: row.updated_at,
  } as Rule;
}

export function getAutomodSettings(guildId: string): AutomodSettings {
  return parseSettings(getAutomodSettingsRow(guildId));
}

export function saveAutomodSettings(guildId: string, settings: AutomodSettings): void {
  saveAutomodSettingsRow({
    guild_id: guildId,
    exempt_role_ids_json: JSON.stringify(settings.exemptRoleIds),
    exempt_channel_ids_json: JSON.stringify(settings.exemptChannelIds),
    trap_channel_id: settings.trapChannelId,
    alert_channel_id: settings.alertChannelId,
  });
}

const readRules = (rows: AutomodRuleRow[]): Rule[] =>
  rows.map(toRule).filter((rule): rule is Rule => rule !== null);

export function getAutomodRules(guildId: string): Rule[] {
  return readRules(automodRuleRows(guildId));
}

export function getEnabledBotRules(guildId: string): Rule[] {
  return readRules(automodBotRuleRows(guildId));
}

export function getNativeRules(guildId: string): Rule[] {
  return readRules(automodNativeRuleRows(guildId));
}

export function getAutomodRule(guildId: string, engine: Engine, kind: RuleKind): Rule | null {
  const row = automodRuleRow(guildId, engine, kind);
  return row ? toRule(row) : null;
}

export function getNativeRuleByExternalId(guildId: string, externalId: string): Rule | null {
  const row = automodRuleByExternalId(guildId, externalId);
  return row ? toRule(row) : null;
}

export function saveAutomodRule(guildId: string, input: RuleInput): void {
  saveAutomodRuleRow({
    guild_id: guildId,
    engine: input.engine,
    kind: input.kind,
    enabled: input.enabled ? 1 : 0,
    config_json: JSON.stringify(input.config),
    punishment: input.punishment,
    timeout_seconds: input.timeoutSeconds,
    escalation: input.escalation ? 1 : 0,
    external_id: null,
    sync_state: input.engine === "discord" ? "pending" : "synced",
    sync_error: null,
    updated_at: Date.now(),
  });
}

export { markAllNativePending, markNativePending, markNativeSyncError, markNativeSynced, pendingNativeGuildIds };

export function retryNativeGuildIds(): string[] {
  const permanent = [MENTION_SPAM_ERROR_PREFIX, "В Discord уже есть правило", "В Discord уже 6 правил", "Нет прав Manage Server"];
  return [...new Set(errorNativeGuilds()
    .filter(row => !row.sync_error || !permanent.some(prefix => row.sync_error!.startsWith(prefix)))
    .map(row => row.guild_id))];
}

export { countRecentAutomodPunishments, hasRecentPunishment, pruneAutomodEvents, recordAutomodEvent } from "../../db/automod.ts";
export type { AutomodEventInput } from "../../db/automod.ts";
