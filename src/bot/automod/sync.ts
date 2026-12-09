import { createHash } from "node:crypto";
import { Events, PermissionFlagsBits, type AutoModerationActionExecution, type AutoModerationRule, type AutoModerationRuleCreateOptions, type AutoModerationRuleEditOptions, type AutoModerationRuleEventType, type AutoModerationRuleTriggerType, type AutoModerationActionType, type AutoModerationTriggerMetadataOptions, type Client, type Guild } from "discord.js";
import { automodTr } from "../../lib/i18n/bot/automod.ts";
import { guildLang, trFor } from "../../lib/i18n/bot.ts";
import { NATIVE_ACTION, NATIVE_TRIGGER, buildNativePayload, isMaxRulesOfTypeError, nativeKindFromName, sameNativePayload, type NativePayload } from "../../lib/automod/native.ts";
import { ruleTitle, type AutomodSettings, type Rule } from "../../lib/automod/rules.ts";
import { getAutomodRule, getAutomodSettings, getNativeRuleByExternalId, getNativeRules, markNativePending, markNativeSyncError, markNativeSynced, pendingNativeGuildIds, retryNativeGuildIds } from "../../db/automod.ts";
import { on } from "../events.ts";
import { logger } from "../../lib/logger.ts";
import { isMissingDiscordResource } from "../../lib/errors.ts";
import { enforcePunishment, logIncident, recordIncident } from "./execute.ts";
import { claimNative } from "./state.ts";

const syncing = new Set<string>();
const syncQueued = new Set<string>();
const pending = new Map<string, { client: Client; guild: Guild; rule: Rule; settings: AutomodSettings; userId: string; channelId: string | null; messageId: string | null; content: string; keyword: string | null; actions: Set<number>; timer: ReturnType<typeof setTimeout> }>();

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

function errorText(error: unknown): string {
  if (!error || typeof error !== "object") return String(error);
  const value = error as { code?: unknown; message?: unknown; rawError?: { code?: unknown; message?: unknown } };
  return [value.code, value.message, value.rawError?.code, value.rawError?.message]
    .filter((part): part is string => typeof part === "string")
    .join(" ");
}

const DEFAULT_MENTION_ERROR = "Встроенное правило Discord Mention Spam нельзя изменить через API. Настройте его вручную в Server Settings → AutoMod.";

function syncErrorMessage(error: unknown): string {
  if (isMaxRulesOfTypeError(error)) {
    return "В Discord уже есть максимум правил этого типа. Отключите или удалите лишнее правило в Server Settings → AutoMod.";
  }
  if (error instanceof Error) return error.message;
  return errorText(error) || String(error);
}

function editablePayload(payload: NativePayload, current: AutoModerationRule, botId: string): NativePayload {
  return current.creatorId === botId ? payload : { ...payload, name: current.name };
}

function actualPayload(rule: AutoModerationRule): NativePayload {
  const meta = rule.triggerMetadata;
  const triggerMetadata: Record<string, unknown> = {};
  if (meta.keywordFilter.length) triggerMetadata.keyword_filter = [...meta.keywordFilter];
  if (meta.regexPatterns.length) triggerMetadata.regex_patterns = [...meta.regexPatterns];
  if (meta.presets.length) triggerMetadata.presets = [...meta.presets];
  if (meta.allowList.length) triggerMetadata.allow_list = [...meta.allowList];
  if (meta.mentionTotalLimit !== null) triggerMetadata.mention_total_limit = meta.mentionTotalLimit;
  if (meta.mentionRaidProtectionEnabled !== null) triggerMetadata.mention_raid_protection_enabled = meta.mentionRaidProtectionEnabled;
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
  if (!rules.length) return;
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
    for (const rule of rules) {
      try {
        const payload = buildNativePayload(rule, settings, t("blocked", { rule: ruleTitle(rule.kind, lang) }));
        const botId = client.user!.id;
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
            // Create our own rule first; if Discord rejects the second slot, adopt an editable one.
            try {
              const created = await guild.autoModerationRules.create(toOptions(payload));
              markNativeSynced(guild.id, rule.kind, created.id, rule.updatedAt);
              continue;
            } catch (error) {
              if (!isMaxRulesOfTypeError(error)) throw error;
              let adopted: AutoModerationRule | null = null;
              for (const candidate of sameTrigger.filter(value => value.creatorId !== botId)) {
                try {
                  adopted = await candidate.edit(toEditOptions({ ...payload, name: candidate.name }));
                  break;
                } catch (adoptError) {
                  if (!isMissingDiscordResource(adoptError)) throw adoptError;
                }
              }
              if (!adopted) {
                markNativeSyncError(guild.id, rule.kind, DEFAULT_MENTION_ERROR, rule.updatedAt);
                continue;
              }
              markNativeSynced(guild.id, rule.kind, adopted.id, rule.updatedAt);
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
        if (!payload.enabled) {
          markNativeSynced(guild.id, rule.kind, null, rule.updatedAt);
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
      if (kind && value.creatorId === client.user!.id && !desiredKinds.has(kind)) {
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

async function syncAll(client: Client): Promise<void> {
  for (const guild of client.guilds.cache.values()) await syncGuild(client, guild);
}

async function syncPending(client: Client): Promise<void> {
  for (const guildId of pendingNativeGuildIds()) {
    const guild = client.guilds.cache.get(guildId);
    if (guild) await syncGuild(client, guild);
  }
}

async function retryFailed(client: Client): Promise<void> {
  for (const guildId of retryNativeGuildIds()) {
    const guild = client.guilds.cache.get(guildId);
    if (guild) await syncGuild(client, guild);
  }
}

function eventKey(event: AutoModerationActionExecution): string {
  const fingerprint = event.messageId ?? createHash("sha1").update(event.content ?? "").digest("hex");
  return `${event.guild.id}:${event.ruleId}:${event.userId}:${fingerprint}`;
}

async function flushNative(entry: NonNullable<ReturnType<typeof pending.get>>): Promise<void> {
  const { client, guild, rule, settings, userId, channelId, messageId, content, keyword, actions } = entry;
  const lang = guildLang(guild.id);
  const reason = trFor(automodTr, lang)("reason", { rule: ruleTitle(rule.kind, lang) });
  const { attempted: attemptPunishment, result } = await enforcePunishment(client, guild, rule, userId, reason, settings, 10_000, actions.has(NATIVE_ACTION.timeout));
  const action = result.applied ? result.action : "none";
  const failed = attemptPunishment && !result.applied;
  recordIncident({
    guildId: guild.id,
    engine: "discord",
    kind: rule.kind,
    userId,
    channelId,
    messageId,
    action,
    keyword,
    detail: failed ? "Наказание не применено" : rule.punishment !== "none" && !attemptPunishment ? "Повтор в окне" : null,
    countMetric: !result.applied || result.action === "none",
  });
  logIncident({ guildId: guild.id, userId, ruleTitle: ruleTitle(rule.kind, lang), source: "native", action, channelId, messageId, keyword, content, failed });
}

function handleNativeEvent(client: Client, event: AutoModerationActionExecution): void {
  const byId = getNativeRuleByExternalId(event.guild.id, event.ruleId);
  const fallbackKind = event.autoModerationRule ? nativeKindFromName(event.autoModerationRule.name) : null;
  const rule = byId ?? (fallbackKind ? getAutomodRule(event.guild.id, "discord", fallbackKind) : null);
  if (!rule) return;
  const key = eventKey(event);
  const existing = pending.get(key);
  if (existing) {
    existing.actions.add(event.action.type);
    return;
  }
  if (!claimNative(key, 10_000)) return;
  const settings = getAutomodSettings(event.guild.id);
  const entry = {
    client,
    guild: event.guild,
    rule,
    settings,
    userId: event.userId,
    channelId: event.channelId,
    messageId: event.messageId,
    content: event.content ?? "",
    keyword: event.matchedKeyword,
    actions: new Set<number>([event.action.type]),
    timer: setTimeout(() => {
      pending.delete(key);
      void flushNative(entry).catch(error => logger.warn("[AUTOMOD] Не удалось обработать событие AutoMod", event.guild.id, error));
    }, 1_000),
  };
  pending.set(key, entry);
  entry.timer.unref();
}

export function registerAutomodNative(client: Client): void {
  on(client, Events.AutoModerationActionExecution, "AUTOMOD:NATIVE_EVENT", event => handleNativeEvent(client, event));
  on(client, Events.AutoModerationRuleDelete, "AUTOMOD:RULE_DELETE", rule => {
    const kind = nativeKindFromName(rule.name);
    if (kind) markNativePending(rule.guild.id, kind);
  });
  on(client, Events.AutoModerationRuleUpdate, "AUTOMOD:RULE_UPDATE", (_oldRule, rule) => {
    const kind = nativeKindFromName(rule.name) ?? getNativeRuleByExternalId(rule.guild.id, rule.id)?.kind ?? null;
    if (kind) markNativePending(rule.guild.id, kind);
  });
  on(client, Events.ClientReady, "AUTOMOD:SYNC_READY", () => syncAll(client));
  setInterval(() => void syncPending(client).catch(error => logger.warn("[AUTOMOD] Ошибка синхронизации", error)), 5_000).unref();
  setInterval(() => void retryFailed(client).catch(error => logger.warn("[AUTOMOD] Ошибка повторной синхронизации", error)), 60_000).unref();
}

export function stopPendingNativeEvents(): void {
  for (const entry of pending.values()) clearTimeout(entry.timer);
  pending.clear();
}
