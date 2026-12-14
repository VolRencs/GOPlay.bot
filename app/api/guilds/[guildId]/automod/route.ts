import { NextResponse } from "next/server.js";
import { guildRoute } from "#lib/guild-access.ts";
import { jsonError, stableJson } from "#lib/json.ts";
import { readJsonRecord } from "#lib/http.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { createKeyedLock } from "#lib/cache.ts";
import { withTransaction } from "#db/database.ts";
import { recordDashboardDiff } from "#lib/dashboard-audit.ts";
import { bumpSettingsVersion } from "#lib/settings-version.ts";
import { RULES, RULE_LIST, defaultRule, describeRule, describeSettings, parseRuleInput, parseSettingsInput, ruleChannelIds, ruleInput, type AutomodGet, type AutomodSettings, type RuleInput } from "#lib/automod/rules.ts";
import { getAutomodRules, getAutomodSettings, getNativeRules, markAllNativePending, saveAutomodRule, saveAutomodSettings } from "#db/automod.ts";

const locks = createKeyedLock();

function channelsOf(settings: AutomodSettings): string[] {
  return [...new Set([settings.trapChannelId, settings.alertChannelId, ...settings.exemptChannelIds].filter((id): id is string => id !== null))];
}

async function validateRuleChannels(guildId: string, input: RuleInput): Promise<Response | null> {
  const ids = ruleChannelIds(input);
  if (!ids.length) return null;
  const result = await validateResources(guildId, { channels: { ids, types: CHANNEL_TYPES.text } });
  return result.ok ? null : resourceError(result);
}

function commitChange(
  guildId: string,
  user: { id: string; name: string },
  prefix: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  write: () => void,
): void {
  withTransaction(() => {
    write();
    bumpSettingsVersion(guildId);
    recordDashboardDiff(guildId, user, AUDIT_SECTION.automod, prefix, before, after);
  });
}

async function saveSettings(guildId: string, user: { id: string; name: string }, raw: unknown): Promise<Response> {
  const parsed = parseSettingsInput(raw);
  if (!parsed.ok) return jsonError(parsed.error);
  const before = getAutomodSettings(guildId);
  const after = parsed.value;
  if (stableJson(before, true) === stableJson(after, true)) return NextResponse.json({ ok: true, unchanged: true });
  if (after.trapChannelId && after.exemptChannelIds.includes(after.trapChannelId)) return jsonError("Trap-канал не может быть в списке исключённых каналов.");
  const channels = channelsOf(after);
  const channelCheck = channels.length ? await validateResources(guildId, { channels: { ids: channels, types: CHANNEL_TYPES.text } }) : { ok: true as const };
  if (!channelCheck.ok) return resourceError(channelCheck);
  const roleCheck = after.exemptRoleIds.length ? await validateResources(guildId, { roles: { ids: after.exemptRoleIds } }) : { ok: true as const };
  if (!roleCheck.ok) return resourceError(roleCheck);
  const nativeRules = getNativeRules(guildId).length;
  commitChange(guildId, user, "Общие настройки: ", describeSettings(before), describeSettings(after), () => {
    saveAutomodSettings(guildId, after);
    markAllNativePending(guildId);
  });
  return NextResponse.json({ ok: true, ...(nativeRules ? { syncState: "pending" } : {}) });
}

async function saveRule(guildId: string, user: { id: string; name: string }, raw: unknown): Promise<Response> {
  const parsed = parseRuleInput(raw);
  if (!parsed.ok) return jsonError(parsed.error);
  const input = parsed.value;
  const current = getAutomodRules(guildId).find(rule => rule.engine === input.engine && rule.kind === input.kind);
  if (current && stableJson(ruleInput(current), true) === stableJson(input, true)) return NextResponse.json({ ok: true, unchanged: true });
  const invalid = await validateRuleChannels(guildId, input);
  if (invalid) return invalid;
  const before = current ? ruleInput(current) : ruleInput(defaultRule(input.kind));
  commitChange(guildId, user, `Правило «${RULES[input.kind].title.ru}»: `, describeRule(before, "ru"), describeRule(input, "ru"), () => {
    saveAutomodRule(guildId, input);
  });
  return NextResponse.json({ ok: true, syncState: input.engine === "discord" ? "pending" : "synced" });
}

export const GET = guildRoute((_, { guildId }) => {
  const existing = new Map(getAutomodRules(guildId).map(rule => [`${rule.engine}:${rule.kind}`, rule]));
  const rules = RULE_LIST.map(def => {
    const current = existing.get(`${def.engine}:${def.kind}`);
    return current ?? defaultRule(def.kind);
  });
  return NextResponse.json<AutomodGet>({ settings: getAutomodSettings(guildId), rules });
});

export const PUT = guildRoute(async (request, { guildId, user }) => {
  const body = await readJsonRecord(request);
  if (!body) return jsonError("Некорректный запрос.");
  return locks(`${guildId}:automod`, async () => {
    if (body.scope === "settings") return saveSettings(guildId, user, body.settings);
    if (body.scope === "rule") return saveRule(guildId, user, body.rule);
    return jsonError("Неизвестная область настроек.");
  });
});
