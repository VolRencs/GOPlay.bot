import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RULES, defaultRule, describeRule, parseConfig,
  parseRuleInput, parseSettingsInput, ruleChannelIds, ruleInput, type BotConfigs, type Rule,
} from "../src/lib/automod/rules.ts";
import { escalatedTimeoutMs, evaluateEmoji, evaluateFlood, extractFeatures, matchDomain, normalizeText, similarity, strongest } from "../src/lib/automod/evaluate.ts";
import { NATIVE_ACTION, NATIVE_SYNC_ERROR, NATIVE_TRIGGER, buildNativePayload, isMaxRulesOfTypeError, isPermanentNativeSyncError, nativeKindFromName, sameNativePayload } from "../src/lib/automod/native.ts";
import { escalationFactor, punishmentRank } from "../src/lib/automod/evaluate.ts";
import { claimEnforcement, claimNative, claimPunishment, pruneAutomodState, recordWindow, releasePunishment, resetAutomodState, windowKey } from "../src/lib/automod/evaluate.ts";

const base = { channelId: "c1", content: "hello", attachments: [] as { name: string; contentType: string | null }[], embeds: [] as never[], stickerCount: 0 };
const features = (content: string, extra: Partial<typeof base> = {}) => extractFeatures({ ...base, ...extra, content });

test("text: normalization and homoglyphs", () => {
  assert.equal(normalizeText("  при\u200Bвет  "), "привет");
  assert.equal(features("ПРИВЕТ!!!").canonical, features("привет").canonical);
  assert.equal(features("пpивeт").canonical, features("привет").canonical);
});

test("text: links, subdomains and obfuscation", () => {
  const value = features("смотри https://evil[.]test/a и example.com");
  assert.ok(value.hosts.includes("evil.test"));
  assert.ok(value.hosts.includes("example.com"));
  assert.equal(matchDomain("cdn.example.com", "example.com"), true);
  assert.equal(matchDomain("notexample.com", "example.com"), false);
  assert.equal(features("discord.gg/abc").invites[0], "abc");
  assert.equal(features("обычный текст 5.0 и readme.md").hasLink, false);
});

test("text: sentence periods are not links, spaced and word obfuscation still work", () => {
  for (const text of ["Привет. Как дела?", "Hello. World", "Hello. world", "It works. Great.", "Цена 5. Отлично"]) {
    assert.equal(features(text).hasLink, false, text);
  }
  for (const text of ["evil [.] test", "evil . test", "evil .test", "evil dot test", "evil точка test"]) {
    assert.ok(features(text).hosts.includes("evil.test"), text);
  }
});

test("text: emoji, caps, media and attachments", () => {
  assert.equal(features("😀😀 <:x:123>").emojiCount, 3);
  assert.ok(features("THIS IS A VERY LOUD MESSAGE").caps.percent > 80);
  assert.equal(features("", { attachments: [{ name: "photo.PNG", contentType: null }] }).mediaTypes.has("image"), true);
  const attachment = features("", { attachments: [{ name: "virus.EXE", contentType: null }] }).attachments[0]!;
  assert.equal(attachment.extension, "exe");
});

test("text: similarity catches near duplicates", () => {
  assert.equal(similarity("hello world", "hello world"), 1);
  assert.ok(similarity("hello world!!!", "hello world??") > 0.8);
  assert.equal(similarity("abc", "xyz"), 0);
});

test("flood: rate, duplicates and fuzzy", () => {
  const config = RULES.flood.defaults as BotConfigs["flood"];
  const now = 1_000;
  const entry = (id: string, text: string, at = now) => ({ id, channelId: "c1", at, text, amount: 1 });
  assert.equal(evaluateFlood(config, features("hello"), [entry("1", "hello")]), null);
  const rate = evaluateFlood(config, features("hello"), [entry("1", "one"), entry("2", "two"), entry("3", "three"), entry("4", "four"), entry("5", "hello")]);
  assert.ok(rate);
  assert.equal(rate?.burst?.length, 5);
  const duplicates = evaluateFlood({ ...config, messages: 100 }, features("hello"), [entry("1", "hello"), entry("2", "hello"), entry("3", "hello")]);
  assert.ok(duplicates);
  const fuzzy = evaluateFlood({ ...config, messages: 100, duplicates: 2 }, features("hello world!!!"), [entry("1", "hello world??"), entry("2", "hello world!!")]);
  assert.ok(fuzzy);
});

test("emoji: per-message and window thresholds", () => {
  const config = RULES.emoji.defaults as BotConfigs["emoji"];
  assert.ok(evaluateEmoji({ ...config, maxPerMessage: 2 }, features("😀😀😀"), []));
  const entries = [{ id: "1", channelId: "c1", at: 1, text: "", amount: config.maxInWindow + 1 }];
  assert.ok(evaluateEmoji(config, features("😀"), entries));
});

test("caps and links evaluators", () => {
  const caps = RULES.caps.evaluate!(RULES.caps.defaults, features("THIS IS A VERY LOUD MESSAGE"));
  assert.ok(caps);
  const blockAll = { ...(RULES.links.defaults as BotConfigs["links"]), channels: [] };
  assert.ok(RULES.links.evaluate!(blockAll, features("https://example.com")));
  const allow = { ...blockAll, mode: "allowlist" as const, domains: ["example.com"] };
  assert.equal(RULES.links.evaluate!(allow, features("https://cdn.example.com")), null);
  assert.ok(RULES.links.evaluate!(allow, features("https://evil.test")));
  const invites = { ...blockAll, blockInvites: true };
  assert.ok(RULES.links.evaluate!(invites, features("discord.gg/abc")));
  assert.equal(RULES.links.evaluate!({ ...invites, allowInviteCodes: ["abc"] }, features("discord.gg/abc")), null);
  assert.equal(RULES.links.evaluate!({ ...blockAll, blockInvites: false }, features("https://discord.gg/abc")), null);
  assert.ok(RULES.links.evaluate!({ ...blockAll, blockInvites: false }, features("https://evil.test")));
  const invitesOnly = { ...blockAll, blockLinks: false, blockInvites: true };
  assert.equal(RULES.links.evaluate!(invitesOnly, features("https://example.com")), null);
  assert.ok(RULES.links.evaluate!(invitesOnly, features("https://discord.gg/abc")));
  const linksOnly = { ...blockAll, blockLinks: true, blockInvites: false };
  assert.ok(RULES.links.evaluate!(linksOnly, features("https://example.com")));
  assert.equal(RULES.links.evaluate!(linksOnly, features("https://discord.gg/abc")), null);
});

test("channel policy and attachments evaluators", () => {
  const policy = { linkOnly: ["c1"], mediaOnly: [], media: "any" as const };
  assert.ok(RULES.channelPolicy.evaluate!(policy, features("plain text")));
  assert.equal(RULES.channelPolicy.evaluate!(policy, features("https://example.com")), null);
  const media = { linkOnly: [], mediaOnly: ["c1"], media: "video" as const };
  assert.ok(RULES.channelPolicy.evaluate!(media, features("", { attachments: [{ name: "a.png", contentType: "image/png" }] })));
  assert.equal(RULES.channelPolicy.evaluate!(media, features("", { attachments: [{ name: "a.mp4", contentType: "video/mp4" }] })), null);
  const files = RULES.attachments.defaults as BotConfigs["attachments"];
  assert.ok(RULES.attachments.evaluate!(files, features("", { attachments: [{ name: "virus.exe", contentType: null }] })));
  assert.equal(RULES.attachments.evaluate!(files, features("", { attachments: [{ name: "photo.png", contentType: "image/png" }] })), null);
});

test("validation: defaults and strict fields", () => {
  const spam = ruleInput(defaultRule("spam"));
  assert.ok(parseRuleInput(spam).ok);
  const prototypeKind = parseRuleInput({ kind: "toString", punishment: "none", config: {} });
  assert.equal(prototypeKind.ok, false);
  const invalidField = parseRuleInput({ ...ruleInput(defaultRule("caps")), config: { minLetters: 10, percent: 70, unknown: 1 } });
  assert.equal(invalidField.ok, false);
  const badRange = parseRuleInput({ ...ruleInput(defaultRule("caps")), config: { minLetters: 0, percent: 70 } });
  assert.equal(badRange.ok, false);
  const escalation = parseRuleInput({ ...ruleInput(defaultRule("caps")), escalation: true, punishment: "warn" });
  assert.equal(escalation.ok, false);
  const links = parseConfig("links", { mode: "allowlist", domains: ["https://Example.COM/path", "example.com"] });
  assert.ok(links.ok);
  if (links.ok) assert.deepEqual((links.value as BotConfigs["links"]).domains, ["example.com"]);
  const attachments = parseConfig("attachments", { extensions: [".EXE", "exe"], mimeTypes: ["Application/X-MSDOWNLOAD"] });
  assert.ok(attachments.ok);
  if (attachments.ok) {
    assert.deepEqual((attachments.value as BotConfigs["attachments"]).extensions, ["exe"]);
    assert.deepEqual((attachments.value as BotConfigs["attachments"]).mimeTypes, ["application/x-msdownload"]);
  }
  assert.equal(parseSettingsInput({ exemptRoleIds: Array.from({ length: 21 }, (_, index) => String(123456789012345 + index)) }).ok, false);
  assert.ok(parseSettingsInput({ exemptRoleIds: ["123456789012345"], trapChannelId: null }).ok);
});

test("validation: required native fields and channel policy overlap", () => {
  assert.equal(parseRuleInput(ruleInput(defaultRule("keywords"))).ok, false);
  assert.equal(parseRuleInput(ruleInput(defaultRule("profiles"))).ok, false);
  const policy = { linkOnly: ["123456789012345"], mediaOnly: ["123456789012345"], media: "any" };
  const parsed = parseRuleInput({ ...ruleInput(defaultRule("channelPolicy")), config: policy });
  assert.equal(parsed.ok, false);
});

test("rules: channel ids and describe", () => {
  const rule = { ...defaultRule("channelPolicy"), config: { linkOnly: ["123456789012345"], mediaOnly: [], media: "any" as const } } as Rule;
  assert.deepEqual(ruleChannelIds(rule), ["123456789012345"]);
  const described = describeRule(ruleInput(rule), "ru");
  assert.ok(Object.keys(described).includes("Только ссылки"));
});

test("native: payloads and comparison", () => {
  const presets = { ...defaultRule("presets"), enabled: true, punishment: "timeout" as const } as Rule;
  const presetPayload = buildNativePayload(presets, { exemptRoleIds: [], exemptChannelIds: [], trapChannelId: null, alertChannelId: "123456789012345" }, "blocked");
  assert.equal(presetPayload.trigger_type, NATIVE_TRIGGER.preset);
  assert.ok(presetPayload.actions.some(action => action.type === NATIVE_ACTION.block));
  assert.equal(presetPayload.actions.some(action => action.type === NATIVE_ACTION.timeout), false);
  const mentions = { ...defaultRule("mentions"), enabled: true, punishment: "timeout" as const } as Rule;
  const mentionPayload = buildNativePayload(mentions, { exemptRoleIds: [], exemptChannelIds: [], trapChannelId: null, alertChannelId: null }, "blocked");
  assert.ok(mentionPayload.actions.some(action => action.type === NATIVE_ACTION.timeout));
  const profile = { ...defaultRule("profiles"), enabled: true } as Rule;
  const profilePayload = buildNativePayload(profile, { exemptRoleIds: [], exemptChannelIds: [], trapChannelId: null, alertChannelId: null }, "blocked");
  assert.ok(profilePayload.actions.some(action => action.type === NATIVE_ACTION.blockInteraction));
  assert.ok(sameNativePayload(presetPayload, { ...presetPayload, exempt_roles: [], actions: [...presetPayload.actions].reverse() }));
  assert.equal(nativeKindFromName("GoPlay AutoMod: keywords"), "keywords");
  assert.equal(nativeKindFromName("Other rule"), null);
});

test("policy: ranking and escalation", () => {
  assert.ok(punishmentRank.ban > punishmentRank.timeout);
  assert.equal(strongest("warn", "kick"), "kick");
  assert.equal(strongest("ban", "timeout"), "ban");
  assert.equal(escalationFactor(0), 1);
  assert.equal(escalationFactor(10), 16);
  assert.equal(escalatedTimeoutMs(60, 2, true, 10_000_000), 240_000);
  assert.equal(escalatedTimeoutMs(60, 2, false, 10_000_000), 60_000);
});

test("state: windows, claims and pruning", () => {
  resetAutomodState();
  const key = windowKey("g1", "u1", "flood", "channel", "c1");
  assert.equal(key, "g1:u1:flood:c1");
  assert.notEqual(key, windowKey("g1", "u1", "emoji", "channel", "c1"), "flood и emoji не делят окно");
  const window = recordWindow(key, { id: "1", channelId: "c1", at: Date.now(), text: "hello", amount: 1 }, 10);
  assert.equal(window.length, 1);
  assert.equal(claimNative("event"), true);
  assert.equal(claimNative("event"), false);
  assert.equal(claimEnforcement("message"), true);
  assert.equal(claimEnforcement("message"), false);
  assert.equal(claimPunishment("punish", 10_000), true);
  assert.equal(claimPunishment("punish", 10_000), false);
  releasePunishment("punish");
  assert.equal(claimPunishment("punish", 10_000), true);
  pruneAutomodState();
  resetAutomodState();
});

test("native sync: detects the per-type rule limit from Discord errors", () => {
  assert.equal(isMaxRulesOfTypeError({ code: 30035, message: "Maximum number of auto moderation rules of this type reached" }), true);
  assert.equal(isMaxRulesOfTypeError({ rawError: { code: "AUTO_MODERATION_MAX_RULES_OF_TYPE_EXCEEDED" } }), true);
  assert.equal(isMaxRulesOfTypeError({ status: 404, message: "Unknown Auto Moderation Rule" }), false);
  assert.equal(isMaxRulesOfTypeError(null), false);
});

test("native sync: название правила и постоянные ошибки классифицируются единообразно", () => {
  assert.equal(nativeKindFromName("GoPlay AutoMod: keywords"), "keywords");
  assert.equal(nativeKindFromName("GoPlay AutoMod: unknown"), null);
  assert.equal(isPermanentNativeSyncError(NATIVE_SYNC_ERROR.maxRules), true);
  assert.equal(isPermanentNativeSyncError(NATIVE_SYNC_ERROR.noPermission), true);
  assert.equal(isPermanentNativeSyncError("boom"), false);
  assert.equal(isPermanentNativeSyncError(null), false);
});
