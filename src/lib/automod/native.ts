import { MAX_TIMEOUT_SECONDS } from "../constants.ts";
import { stableJson } from "../json.ts";
import type { AutomodSettings, Preset, Rule, RuleKind } from "./rules.ts";

const MANAGED_PREFIX = "GoPlay AutoMod:";
export const MENTION_SPAM_ERROR_PREFIX = "Встроенное правило Discord Mention Spam";
export const NATIVE_TRIGGER = { keyword: 1, spam: 3, preset: 4, mentions: 5, profile: 6 } as const;
export const NATIVE_ACTION = { block: 1, alert: 2, timeout: 3, blockInteraction: 4 } as const;
const NATIVE_PRESET: Record<Preset, number> = { profanity: 1, sexual: 2, slurs: 3 };

type NativeAction = { type: number; metadata?: { channel_id?: string; duration_seconds?: number; custom_message?: string } };
export type NativePayload = {
  name: string;
  event_type: number;
  trigger_type: number;
  trigger_metadata: Record<string, unknown>;
  actions: NativeAction[];
  enabled: boolean;
  exempt_roles: string[];
  exempt_channels: string[];
};

function timeouts(kind: RuleKind): boolean {
  return kind === "keywords" || kind === "mentions";
}

export function buildNativePayload(rule: Rule, settings: AutomodSettings, blockMessage: string): NativePayload {
  const actions: NativeAction[] = [];
  if (rule.kind === "profiles") actions.push({ type: NATIVE_ACTION.blockInteraction });
  else actions.push({ type: NATIVE_ACTION.block, metadata: { custom_message: blockMessage.slice(0, 150) } });
  if (settings.alertChannelId) actions.push({ type: NATIVE_ACTION.alert, metadata: { channel_id: settings.alertChannelId } });
  if (rule.punishment === "timeout" && timeouts(rule.kind)) {
    actions.push({ type: NATIVE_ACTION.timeout, metadata: { duration_seconds: Math.min(MAX_TIMEOUT_SECONDS, Math.max(1, rule.timeoutSeconds)) } });
  }
  const triggerMetadata = (() => {
    if (rule.kind === "presets") {
      const config = rule.config as { presets: Preset[]; allowList: string[] };
      return { presets: config.presets.map(preset => NATIVE_PRESET[preset]), ...(config.allowList.length ? { allow_list: config.allowList } : {}) };
    }
    if (rule.kind === "keywords") {
      const config = rule.config as { keywords: string[]; regex: string[]; allowList: string[] };
      return { ...(config.keywords.length ? { keyword_filter: config.keywords } : {}), ...(config.regex.length ? { regex_patterns: config.regex } : {}), ...(config.allowList.length ? { allow_list: config.allowList } : {}) };
    }
    if (rule.kind === "mentions") {
      const config = rule.config as { limit: number; raidProtection: boolean };
      return { mention_total_limit: config.limit, mention_raid_protection_enabled: config.raidProtection };
    }
    if (rule.kind === "profiles") {
      const config = rule.config as { keywords: string[]; allowList: string[] };
      return { ...(config.keywords.length ? { keyword_filter: config.keywords } : {}), ...(config.allowList.length ? { allow_list: config.allowList } : {}) };
    }
    return {};
  })();
  return {
    name: `${MANAGED_PREFIX} ${rule.kind}`,
    event_type: rule.kind === "profiles" ? 2 : 1,
    trigger_type: rule.kind === "presets" ? NATIVE_TRIGGER.preset : rule.kind === "keywords" ? NATIVE_TRIGGER.keyword : rule.kind === "spam" ? NATIVE_TRIGGER.spam : rule.kind === "mentions" ? NATIVE_TRIGGER.mentions : NATIVE_TRIGGER.profile,
    trigger_metadata: triggerMetadata,
    actions,
    enabled: rule.enabled,
    exempt_roles: settings.exemptRoleIds,
    exempt_channels: settings.exemptChannelIds,
  };
}

export function sameNativePayload(left: NativePayload, right: NativePayload): boolean {
  return stableJson(left, true) === stableJson(right, true);
}

export function nativeKindFromName(name: string): RuleKind | null {
  if (!name.startsWith(`${MANAGED_PREFIX} `)) return null;
  const kind = name.slice(MANAGED_PREFIX.length).trim();
  return ["presets", "keywords", "spam", "mentions", "profiles"].includes(kind) ? kind as RuleKind : null;
}

export function isMaxRulesOfTypeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { code?: unknown; message?: unknown; rawError?: { code?: unknown; message?: unknown } };
  const text = [value.code, value.message, value.rawError?.code, value.rawError?.message]
    .filter((part): part is string | number => typeof part === "string" || typeof part === "number")
    .map(String)
    .join(" ");
  return /AUTO_MODERATION_MAX_RULES_OF_TYPE_EXCEEDED|maximum number of auto moderation rules of this type/i.test(text);
}
