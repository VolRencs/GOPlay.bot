import { MAX_TIMEOUT_SECONDS } from "../constants.ts";
import { discordErrorText } from "../errors.ts";
import { stableJson } from "../json.ts";
import { NATIVE_RULES, type AutomodSettings, type Preset, type Rule, type RuleKind } from "./rules.ts";

const MANAGED_PREFIX = "GoPlay AutoMod:";
export const MENTION_SPAM_ERROR_PREFIX = "Встроенное правило Discord Mention Spam";
export const NATIVE_TRIGGER = { keyword: 1, spam: 3, preset: 4, mentions: 5, profile: 6 } as const;
const NATIVE_KINDS = new Set<string>(NATIVE_RULES.map(rule => rule.kind));
const TRIGGER_BY_KIND = {
  presets: NATIVE_TRIGGER.preset,
  keywords: NATIVE_TRIGGER.keyword,
  spam: NATIVE_TRIGGER.spam,
  mentions: NATIVE_TRIGGER.mentions,
  profiles: NATIVE_TRIGGER.profile,
} satisfies Partial<Record<RuleKind, number>>;
export const NATIVE_SYNC_ERROR = {
  noPermission: "Нет прав Manage Server для управления AutoMod",
  maxRules: "В Discord уже есть максимум правил этого типа. Отключите или удалите лишнее правило в Server Settings → AutoMod.",
  alreadyExists: "В Discord уже есть правило этого типа. Отключите или удалите его в Server Settings → AutoMod.",
  keywordLimit: "В Discord уже 6 правил со своими словами. Удалите лишнее правило в Server Settings → AutoMod.",
  mentionSpam: `${MENTION_SPAM_ERROR_PREFIX} нельзя изменить через API. Настройте его вручную в Server Settings → AutoMod.`,
} as const;
const PERMANENT_SYNC_ERRORS = [MENTION_SPAM_ERROR_PREFIX, NATIVE_SYNC_ERROR.noPermission, NATIVE_SYNC_ERROR.maxRules, NATIVE_SYNC_ERROR.alreadyExists, NATIVE_SYNC_ERROR.keywordLimit];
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
      const config = rule.config;
      return { presets: config.presets.map(preset => NATIVE_PRESET[preset]), ...(config.allowList.length ? { allow_list: config.allowList } : {}) };
    }
    if (rule.kind === "keywords") {
      const config = rule.config;
      return { ...(config.keywords.length ? { keyword_filter: config.keywords } : {}), ...(config.regex.length ? { regex_patterns: config.regex } : {}), ...(config.allowList.length ? { allow_list: config.allowList } : {}) };
    }
    if (rule.kind === "mentions") {
      const config = rule.config;
      return { mention_total_limit: config.limit, mention_raid_protection_enabled: config.raidProtection };
    }
    if (rule.kind === "profiles") {
      const config = rule.config;
      return { ...(config.keywords.length ? { keyword_filter: config.keywords } : {}), ...(config.allowList.length ? { allow_list: config.allowList } : {}) };
    }
    return {};
  })();
  return {
    name: `${MANAGED_PREFIX} ${rule.kind}`,
    event_type: rule.kind === "profiles" ? 2 : 1,
    trigger_type: TRIGGER_BY_KIND[rule.kind as keyof typeof TRIGGER_BY_KIND] ?? NATIVE_TRIGGER.profile,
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
  return NATIVE_KINDS.has(kind) ? kind as RuleKind : null;
}

export function isMaxRulesOfTypeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const text = discordErrorText(error, { includeNumbers: true });
  return /AUTO_MODERATION_MAX_RULES_OF_TYPE_EXCEEDED|maximum number of auto moderation rules of this type/i.test(text);
}

export function isPermanentNativeSyncError(error: string | null | undefined): boolean {
  return Boolean(error && PERMANENT_SYNC_ERRORS.some(prefix => error.startsWith(prefix)));
}
