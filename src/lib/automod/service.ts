import { withKeyLock } from "../cache.ts";
import { commitGuildChange, recordDashboardDiff } from "../dashboard-audit.ts";
import { CHANNEL_TYPES, ensureResources } from "../guild-resources.ts";
import { ApiError, stableJson } from "../json.ts";
import { AUDIT_SECTION } from "../labels.ts";
import {
  RULES, RULE_LIST, defaultRule, describeRule, describeSettings, parseRuleInput, parseSettingsInput, ruleChannelIds, ruleInput,
  type AutomodGet, type AutomodSettings, type RuleInput,
} from "./rules.ts";
import { getAutomodRule, getAutomodRules, getAutomodSettings, markAllNativePending, saveAutomodRule, saveAutomodSettings } from "../../db/automod.ts";

type Actor = { id: string; name: string };

function channelsOf(settings: AutomodSettings): string[] {
  return [...new Set([settings.trapChannelId, settings.alertChannelId, ...settings.exemptChannelIds].filter((id): id is string => id !== null))];
}

async function validateRuleChannels(guildId: string, input: RuleInput): Promise<void> {
  const ids = ruleChannelIds(input);
  if (ids.length) await ensureResources(guildId, { channels: { ids, types: CHANNEL_TYPES.text } });
}

function commitChange(
  guildId: string,
  user: Actor,
  prefix: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  write: () => void,
): void {
  commitGuildChange(guildId, write, () => recordDashboardDiff(guildId, user, AUDIT_SECTION.automod, prefix, before, after, undefined, true));
}

export function automodSnapshot(guildId: string): AutomodGet {
  const existing = new Map(getAutomodRules(guildId).map(rule => [`${rule.engine}:${rule.kind}`, rule]));
  return {
    settings: getAutomodSettings(guildId),
    rules: RULE_LIST.map(def => existing.get(`${def.engine}:${def.kind}`) ?? defaultRule(def.kind)),
  };
}

async function saveSettings(guildId: string, user: Actor, raw: unknown): Promise<{ ok: true; unchanged?: boolean; syncState?: "pending" }> {
  const parsed = parseSettingsInput(raw);
  if (!parsed.ok) throw new ApiError(400, parsed.error);
  const before = getAutomodSettings(guildId);
  const after = parsed.value;
  if (stableJson(before, true) === stableJson(after, true)) return { ok: true, unchanged: true };
  if (after.trapChannelId && after.exemptChannelIds.includes(after.trapChannelId)) {
    throw new ApiError(400, "Trap-канал не может быть в списке исключённых каналов.");
  }
  const channels = channelsOf(after);
  await ensureResources(
    guildId,
    ...(channels.length ? [{ channels: { ids: channels, types: CHANNEL_TYPES.text } }] : []),
    ...(after.exemptRoleIds.length ? [{ roles: { ids: after.exemptRoleIds } }] : []),
  );
  let pendingNative = 0;
  commitChange(guildId, user, "Общие настройки: ", describeSettings(before), describeSettings(after), () => {
    saveAutomodSettings(guildId, after);
    pendingNative = markAllNativePending(guildId);
  });
  return { ok: true, ...(pendingNative ? { syncState: "pending" as const } : {}) };
}

async function saveRule(guildId: string, user: Actor, raw: unknown): Promise<{ ok: true; unchanged?: boolean; syncState?: "pending" | "synced" }> {
  const parsed = parseRuleInput(raw);
  if (!parsed.ok) throw new ApiError(400, parsed.error);
  const input = parsed.value;
  const current = getAutomodRule(guildId, input.engine, input.kind);
  const currentInput = current ? ruleInput(current) : null;
  if (currentInput && stableJson(currentInput, true) === stableJson(input, true)) return { ok: true, unchanged: true };
  await validateRuleChannels(guildId, input);
  const before = currentInput ?? ruleInput(defaultRule(input.kind));
  commitChange(guildId, user, `Правило «${RULES[input.kind].title.ru}»: `, describeRule(before, "ru"), describeRule(input, "ru"), () => {
    saveAutomodRule(guildId, input);
  });
  return { ok: true, syncState: input.engine === "discord" ? "pending" : "synced" };
}

/** Applies an automod PUT body under the guild automod lock. */
export function updateAutomod(guildId: string, user: Actor, body: Record<string, unknown>): Promise<{ ok: true; unchanged?: boolean; syncState?: "pending" | "synced" }> {
  return withKeyLock(`${guildId}:automod`, async () => {
    if (body.scope === "settings") return saveSettings(guildId, user, body.settings);
    if (body.scope === "rule") return saveRule(guildId, user, body.rule);
    throw new ApiError(400, "Неизвестная область настроек.");
  });
}
