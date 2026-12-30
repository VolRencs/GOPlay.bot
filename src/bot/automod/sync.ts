import { hash } from "node:crypto";
import { Events, PermissionFlagsBits, type AutoModerationActionExecution, type AutoModerationRule, type AutoModerationRuleCreateOptions, type AutoModerationRuleEditOptions, type AutoModerationRuleEventType, type AutoModerationRuleTriggerType, type AutoModerationActionType, type AutoModerationTriggerMetadataOptions, type Client, type Guild } from "discord.js";
import { automodTr, guildLang, trFor } from "../../lib/i18n.ts";
import { MENTION_SPAM_ERROR_PREFIX, NATIVE_ACTION, NATIVE_TRIGGER, buildNativePayload, isMaxRulesOfTypeError, nativeKindFromName, sameNativePayload, type NativePayload } from "../../lib/automod/native.ts";
import { ruleTitle, type AutomodSettings, type Rule } from "../../lib/automod/rules.ts";
import { getAutomodRule, getAutomodSettings, getNativeRuleByExternalId, getNativeRules, markNativePending, markNativeSyncError, markNativeSynced, pendingNativeGuildIds, retryNativeGuildIds } from "../../db/automod.ts";
import { on, runtime } from "../runtime/registry.ts";
import { logger } from "../../lib/logger.ts";
import { discordErrorText } from "../../lib/errors.ts";
import { enforcePunishment, reportIncident } from "./execute.ts";
import { claimNative } from "../../lib/automod/evaluate.ts";

const syncing = new Set<string>();
const syncQueued = new Set<string>();
type PendingNative = { client: Client; guild: Guild; rule: Rule; settings: AutomodSettings; userId: string; channelId: string | null; messageId: string | null; content: string; keyword: string | null; timeout: boolean; actions: Set<number>; timer: ReturnType<typeof setTimeout> };
const pending = new Map<string, PendingNative>();
const nativeActions = new Map<string, { types: Set<number>; expiresAt: number }>();
const inFlightNative = new Set<Promise<void>>();

function toOptions(payload: NativePayload): AutoModerationRuleCreateOptions {
  const metadata: AutoModerationTriggerMetadataOptions = {};
  const source = payload.trigger_metadata;
  if (Array.isArray(source.keyword_filter)) metadata.keywordFilter = source.keyword_filter;
  if (Array.isArray(source.regex_patterns)) metadata.regexPatterns = source.regex_patterns;
  if (Array.isArray(source.presets)) metadata.presets = source.presets as number[];
  if (Array.isArray(source.allow_list)) metadata.allowList = source.allow_list;
  if (typeof source.mention_total_limit === "number") metadata.mentionTotalLimit = source.mention_total_limit;
  if (typeof source.mention_raid_protection_enabled === "boolean") metadata.mentionRaidProtectionEnabled = source.mention_raid_protection_enabled;
  const options: AutoModerationRuleCreateOptions = {
    name: payload.name,
    eventType: payload.event_type as AutoModerationRuleEventType,
    triggerType: payload.trigger_type as AutoModerationRuleTriggerType,
    actions: payload.actions.map(action => ({
      type: action.type as AutoModerationActionType,
      ...(action.metadata ? { metadata: {
        ...(action.metadata.channel_id ? { channel: action.metadata.channel_id } : {}),
        ...(action.metadata.duration_seconds ? { durationSeconds: action.metadata.duration_seconds } : {}),
        ...(action.metadata.custom_message ? { customMessage: action.metadata.custom_message } : {}),
      } } : {}),
    })),
    enabled: payload.enabled,
    exemptRoles: payload.exempt_roles,
    exemptChannels: payload.exempt_channels,
  };
  if (Object.keys(metadata).length) options.triggerMetadata = metadata;
  return options;
}

function toEditOptions(payload: NativePayload): AutoModerationRuleEditOptions {
  const { triggerType: _triggerType, ...options } = toOptions(payload);
  return options;
}

const DEFAULT_MENTION_ERROR = `${MENTION_SPAM_ERROR_PREFIX} нельзя изменить через API. Настройте его вручную в Server Settings → AutoMod.`;

function syncErrorMessage(error: unknown): string {
  if (isMaxRulesOfTypeError(error)) {
    return "В Discord уже есть максимум правил этого типа. Отключите или удалите лишнее правило в Server Settings → AutoMod.";
  }
  if (error instanceof Error) return error.message;
  return discordErrorText(error) || String(error);
}

function editablePayload(payload: NativePayload, current: AutoModerationRule, botId: string): NativePayload {
  return current.creatorId === botId ? payload : { ...payload, name: current.name };
}

function actualPayload(rule: AutoModerationRule): NativePayload {
  const meta = rule.triggerMetadata;
  const triggerMetadata: Record<string, unknown> = {};
  if (rule.triggerType === NATIVE_TRIGGER.mentions) {
    if (meta.mentionTotalLimit !== null) triggerMetadata.mention_total_limit = meta.mentionTotalLimit;
    if (meta.mentionRaidProtectionEnabled !== null) triggerMetadata.mention_raid_protection_enabled = meta.mentionRaidProtectionEnabled;
  } else {
    if (meta.keywordFilter.length) triggerMetadata.keyword_filter = [...meta.keywordFilter];
    if (meta.regexPatterns.length) triggerMetadata.regex_patterns = [...meta.regexPatterns];
    if (meta.presets.length) triggerMetadata.presets = [...meta.presets];
    if (meta.allowList.length) triggerMetadata.allow_list = [...meta.allowList];
  }
  return {
    name: rule.name,
    event_type: rule.eventType,
    trigger_type: rule.triggerType,
    trigger_metadata: triggerMetadata,
    actions: rule.actions.map(action => {
      const metadata = {
        ...(action.metadata.channelId ? { channel_id: action.metadata.channelId } : {}),
        ...(action.metadata.durationSeconds ? { duration_seconds: action.metadata.durationSeconds } : {}),
        ...(action.metadata.customMessage ? { custom_message: action.metadata.customMessage } : {}),
      };
      return { type: action.type, ...(Object.keys(metadata).length ? { metadata } : {}) };
    }),
    enabled: rule.enabled,
    exempt_roles: [...rule.exemptRoles.keys()],
    exempt_channels: [...rule.exemptChannels.keys()],
  };
}

async function syncGuild(client: Client, guild: Guild): Promise<void> {
  if (syncing.has(guild.id)) {
    syncQueued.add(guild.id);
    return;
  }
  const rules = getNativeRules(guild.id);
  const me = guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageGuild)) {
    for (const rule of rules) markNativeSyncError(guild.id, rule.kind, "Нет прав Manage Server для управления AutoMod", rule.updatedAt);
    return;
  }
  syncing.add(guild.id);
  const lang = guildLang(guild.id);
  const t = trFor(automodTr, lang);
  const settings = getAutomodSettings(guild.id);
  try {
    const actual = await guild.autoModerationRules.fetch();
    const desiredKinds = new Set(rules.map(rule => rule.kind));
    const botId = client.user!.id;
    for (const rule of rules) {
      try {
        const payload = buildNativePayload(rule, settings, t("blocked", { rule: ruleTitle(rule.kind, lang) }));
        let current = rule.externalId ? actual.get(rule.externalId) : undefined;
        if (current && current.triggerType !== payload.trigger_type) current = undefined;
        if (current && current.creatorId !== botId && rule.kind !== "mentions") current = undefined;
        if (!current) {
          const sameTrigger = [...actual.values()].filter(value => value.triggerType === payload.trigger_type);
          const botRule = sameTrigger.find(value => value.creatorId === botId);
          if (botRule) current = botRule;
          else if (!payload.enabled) {
            markNativeSynced(guild.id, rule.kind, null, rule.updatedAt);
            continue;
          } else if (rule.kind === "mentions") {
            // Discord's built-in Mention Spam rule is not editable through the API.
            // Create our own rule; if Discord rejects the extra slot, record a sync error.
            try {
              const created = await guild.autoModerationRules.create(toOptions(payload));
              markNativeSynced(guild.id, rule.kind, created.id, rule.updatedAt);
              continue;
            } catch (error) {
              if (!isMaxRulesOfTypeError(error)) throw error;
              markNativeSyncError(guild.id, rule.kind, DEFAULT_MENTION_ERROR, rule.updatedAt);
              continue;
            }
          } else if (payload.trigger_type !== NATIVE_TRIGGER.keyword && sameTrigger.length > 0) {
            markNativeSyncError(guild.id, rule.kind, "В Discord уже есть правило этого типа. Отключите или удалите его в Server Settings → AutoMod.", rule.updatedAt);
            continue;
          } else if (payload.trigger_type === NATIVE_TRIGGER.keyword && sameTrigger.length >= 6) {
            markNativeSyncError(guild.id, rule.kind, "В Discord уже 6 правил со своими словами. Удалите лишнее правило в Server Settings → AutoMod.", rule.updatedAt);
            continue;
          }
        }
        const effective = current ? editablePayload(payload, current, botId) : payload;
        if (current && sameNativePayload(effective, actualPayload(current))) {
          markNativeSynced(guild.id, rule.kind, current.id, rule.updatedAt);
          continue;
        }
        if (current) {
          const edited = await current.edit(toEditOptions(effective));
          markNativeSynced(guild.id, rule.kind, edited.id, rule.updatedAt);
          continue;
        }
        const created = await guild.autoModerationRules.create(toOptions(payload));
        markNativeSynced(guild.id, rule.kind, created.id, rule.updatedAt);
      } catch (error) {
        logger.warn("[AUTOMOD] Не удалось синхронизировать правило", guild.id, rule.kind, error);
        markNativeSyncError(guild.id, rule.kind, syncErrorMessage(error), rule.updatedAt);
      }
    }
    for (const value of actual.values()) {
      const kind = nativeKindFromName(value.name);
      if (kind && value.creatorId === botId && !desiredKinds.has(kind)) {
        await value.delete("Правило больше не используется ботом").catch(() => null);
      }
    }
  } catch (error) {
    logger.warn("[AUTOMOD] Не удалось загрузить правила Discord AutoMod", guild.id, error);
    for (const rule of rules) markNativeSyncError(guild.id, rule.kind, syncErrorMessage(error), rule.updatedAt);
  } finally {
    syncing.delete(guild.id);
    if (syncQueued.delete(guild.id)) {
      queueMicrotask(() => void syncGuild(client, guild).catch(error => logger.warn("[AUTOMOD] Ошибка повторной синхронизации", guild.id, error)));
    }
  }
}

async function syncGuildIds(client: Client, guildIds: Iterable<string>): Promise<void> {
  for (const guildId of guildIds) {
    const guild = client.guilds.cache.get(guildId);
    if (guild) await syncGuild(client, guild);
  }
}

async function syncAll(client: Client): Promise<void> {
  await syncGuildIds(client, client.guilds.cache.keys());
}

async function syncPending(client: Client): Promise<void> {
  await syncGuildIds(client, pendingNativeGuildIds());
}

async function retryFailed(client: Client): Promise<void> {
  await syncGuildIds(client, retryNativeGuildIds());
}

function eventKey(event: AutoModerationActionExecution): string {
  const fingerprint = event.messageId ?? hash("sha1", event.content ?? "", "hex");
  return `${event.guild.id}:${event.ruleId}:${event.userId}:${fingerprint}`;
}

async function flushNative(entry: NonNullable<ReturnType<typeof pending.get>>): Promise<void> {
  const { client, guild, rule, settings, userId, channelId, messageId, content, keyword, timeout } = entry;
  const lang = guildLang(guild.id);
  const reason = trFor(automodTr, lang)("reason", { rule: ruleTitle(rule.kind, lang) });
  const { attempted: attemptPunishment, result } = await enforcePunishment(client, guild, rule, userId, reason, settings, 10_000, timeout);
  const action = result.applied ? result.action : "none";
  const failed = attemptPunishment && !result.applied;
  reportIncident({
    guildId: guild.id,
    engine: "discord",
    kind: rule.kind,
    userId,
    channelId,
    messageId,
    action,
    ruleTitle: ruleTitle(rule.kind, lang),
    source: "native",
    keyword,
    content,
    failed,
    countMetric: !result.applied || result.action === "none",
  });
}

function runNative(entry: NonNullable<ReturnType<typeof pending.get>>): Promise<void> {
  const task = flushNative(entry).catch(error => logger.warn("[AUTOMOD] Не удалось обработать событие AutoMod", entry.guild.id, error));
  inFlightNative.add(task);
  void task.finally(() => inFlightNative.delete(task));
  return task;
}

function handleNativeEvent(client: Client, event: AutoModerationActionExecution): void {
  const byId = getNativeRuleByExternalId(event.guild.id, event.ruleId);
  const fallbackKind = event.autoModerationRule ? nativeKindFromName(event.autoModerationRule.name) : null;
  const rule = byId ?? (fallbackKind ? getAutomodRule(event.guild.id, "discord", fallbackKind) : null);
  if (!rule) return;
  const key = eventKey(event);
  const actionType = event.action.type;
  const now = Date.now();
  const existing = pending.get(key);
  if (existing) {
    if (existing.actions.has(actionType)) return;
    existing.actions.add(actionType);
    nativeActions.get(key)?.types.add(actionType);
    existing.timeout ||= actionType === NATIVE_ACTION.timeout;
    return;
  }
  let actions = nativeActions.get(key);
  if (actions && actions.expiresAt <= now) {
    nativeActions.delete(key);
    actions = undefined;
  }
  if (actions) {
    if (actions.types.has(actionType)) return;
    actions.types.add(actionType);
  } else {
    if (!claimNative(key)) return;
    actions = { types: new Set([actionType]), expiresAt: now + 10_000 };
    nativeActions.set(key, actions);
  }
  if (nativeActions.size > 1_000) {
    for (const [actionKey, record] of nativeActions) if (record.expiresAt <= now) nativeActions.delete(actionKey);
  }
  const settings = getAutomodSettings(event.guild.id);
  const entry: PendingNative = {
    client,
    guild: event.guild,
    rule,
    settings,
    userId: event.userId,
    channelId: event.channelId,
    messageId: event.messageId,
    content: event.content ?? "",
    keyword: event.matchedKeyword,
    timeout: actionType === NATIVE_ACTION.timeout,
    actions: new Set([actionType]),
    timer: setTimeout(() => {
      pending.delete(key);
      void runNative(entry);
    }, 1_000),
  };
  pending.set(key, entry);
  entry.timer.unref();
}

export function registerAutomodNative(client: Client): void {
  on(client, Events.AutoModerationActionExecution, "AUTOMOD:NATIVE_EVENT", event => handleNativeEvent(client, event));
  const markRulePending = (rule: { id: string; name: string; guild: { id: string } }) => {
    const kind = nativeKindFromName(rule.name) ?? getNativeRuleByExternalId(rule.guild.id, rule.id)?.kind ?? null;
    if (kind) markNativePending(rule.guild.id, kind);
  };
  on(client, Events.AutoModerationRuleDelete, "AUTOMOD:RULE_DELETE", markRulePending);
  on(client, Events.AutoModerationRuleUpdate, "AUTOMOD:RULE_UPDATE", (_oldRule, rule) => markRulePending(rule));
  on(client, Events.ClientReady, "AUTOMOD:SYNC_READY", () => syncAll(client));
  runtime.timer("automod:sync", 5_000, "AUTOMOD:SYNC", () => syncPending(client));
  runtime.timer("automod:retry", 60_000, "AUTOMOD:RETRY", () => retryFailed(client));
}

export async function flushPendingNativeEvents(): Promise<void> {
  const entries = [...pending.values()];
  pending.clear();
  const tasks = entries.map(entry => {
    clearTimeout(entry.timer);
    return runNative(entry);
  });
  await Promise.allSettled([...inFlightNative, ...tasks]);
}
