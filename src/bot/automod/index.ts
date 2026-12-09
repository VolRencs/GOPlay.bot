import { Events, PermissionFlagsBits, type Client, type GuildMember, type Message } from "discord.js";
import { automodTr } from "../../lib/i18n/bot/automod.ts";
import { guildLang, trFor } from "../../lib/i18n/bot.ts";
import { RULES, evaluateEmoji, evaluateFlood, ruleTitle, type BotConfigs, type Punishment, type Rule, type WindowEntry } from "../../lib/automod/rules.ts";
import { strongest } from "../../lib/automod/policy.ts";
import { extractFeatures } from "../../lib/automod/text.ts";
import { getAutomodSettings, getEnabledBotRules } from "../../db/automod.ts";
import { clearBotAction, markBotAction } from "../logging/index.ts";
import { purgeUserMessages, recordPunishmentOnceAndOffer } from "../moderation/index.ts";
import { on } from "../events.ts";
import { createKeyedLock } from "../../lib/cache.ts";
import { claimEnforcement, claimPunishment, pruneAutomodState, recordWindow, releasePunishment, windowKey } from "./state.ts";
import { applyPunishment, deleteMessages, logIncident, recordIncident } from "./execute.ts";
import { isExemptChannel, isExemptMember } from "./access.ts";
import { registerAutomodNative, stopPendingNativeEvents } from "./sync.ts";

const locks = createKeyedLock();
let registered = false;

function messageFeatures(message: Message<true>) {
  return extractFeatures({
    channelId: message.channelId,
    content: message.content,
    attachments: [...message.attachments.values()].map(attachment => ({ name: attachment.name, contentType: attachment.contentType })),
    embeds: message.embeds.map(embed => ({ url: embed.url, image: embed.image, video: embed.video, thumbnail: embed.thumbnail })),
    stickerCount: message.stickers.size,
    mentionCount: message.mentions.users.size + message.mentions.roles.size,
    everyone: message.mentions.everyone,
  });
}

async function handleTrap(client: Client, message: Message<true>, member: GuildMember): Promise<void> {
  const guild = message.guild;
  const lang = guildLang(guild.id);
  const t = trFor(automodTr, lang);
  const reason = t("trapReason");
  markBotAction(guild.id, "message_delete", message.id);
  await message.delete().catch(() => null);
  void purgeUserMessages(guild, message.author.id, 24);
  let banned = false;
  if (member.bannable && guild.members.me?.permissions.has(PermissionFlagsBits.BanMembers)) {
    markBotAction(guild.id, "member_ban", member.id);
    banned = await member.ban({ reason }).then(() => true, () => false);
    if (!banned) clearBotAction(guild.id, "member_ban", member.id);
  }
  if (banned) recordPunishmentOnceAndOffer(client, { guildId: guild.id, guildName: guild.name, userId: member.id, type: "ban", reason, moderatorId: "automod" });
  recordIncident({ guildId: guild.id, engine: "bot", kind: "trap", userId: member.id, channelId: message.channelId, messageId: message.id, action: banned ? "ban" : "none", detail: t(banned ? "trapDone" : "trapFailed"), countMetric: !banned });
  logIncident({ guildId: guild.id, userId: member.id, ruleTitle: t("trapTitle"), source: "bot", action: banned ? "ban" : "none", channelId: message.channelId, messageId: message.id, content: message.content, failed: !banned });
}

async function handleMessage(client: Client, message: Message<true>, edited: boolean): Promise<void> {
  const guild = message.guild;
  if (message.author.bot || message.webhookId || message.system) return;
  const member = message.member ?? await guild.members.fetch(message.author.id).catch(() => null);
  if (!member) return;
  const settings = getAutomodSettings(guild.id);
  if (isExemptChannel(message.channelId, settings) || isExemptMember(member, settings)) return;
  if (!edited && !claimEnforcement(`${guild.id}:${message.id}:create`, 30_000)) return;
  if (settings.trapChannelId === message.channelId) return handleTrap(client, message, member);
  const rules = getEnabledBotRules(guild.id);
  if (!rules.length) return;
  const features = messageFeatures(message);
  const lang = guildLang(guild.id);
  const now = Date.now();
  const matches: { rule: Rule; evidence: string; burst: WindowEntry[] }[] = [];
  for (const rule of rules) {
    if (rule.kind === "flood") {
      if (edited) continue;
      const config = rule.config as { messages: number; duplicates: number; windowSeconds: number; scope: "channel" | "guild"; fuzzy: boolean };
      const key = windowKey(guild.id, message.author.id, config.scope, message.channelId);
      const entries = recordWindow(key, { id: message.id, channelId: message.channelId, at: now, text: features.canonical, amount: 1 }, config.windowSeconds);
      const data = evaluateFlood(rule.config, features, entries);
      if (data) matches.push({ rule, evidence: data.evidence, burst: data.burst ?? [] });
      continue;
    }
    if (rule.kind === "emoji") {
      const config = rule.config as { maxPerMessage: number; maxInWindow: number; windowSeconds: number };
      const key = windowKey(guild.id, message.author.id, "channel", message.channelId);
      const entries = edited ? [] : recordWindow(key, { id: message.id, channelId: message.channelId, at: now, text: "", amount: features.emojiCount }, config.windowSeconds);
      const data = evaluateEmoji(rule.config, features, entries);
      if (data) matches.push({ rule, evidence: data.evidence, burst: data.burst ?? [] });
      continue;
    }
    const data = RULES[rule.kind].evaluate?.(rule.config, features);
    if (data) matches.push({ rule, evidence: data.evidence, burst: data.burst ?? [] });
  }
  if (!matches.length) return;
  const punishment = matches.reduce<Punishment>((current, match) => strongest(current, match.rule.punishment), "none");
  const primary = matches.find(match => match.rule.punishment === punishment)?.rule ?? matches[0]!.rule;
  const burst = new Map<string, { id: string; channelId: string }>();
  for (const match of matches) for (const entry of match.burst) burst.set(entry.id, { id: entry.id, channelId: entry.channelId });
  if (!burst.size) burst.set(message.id, { id: message.id, channelId: message.channelId });
  const names = [...new Set(matches.map(match => ruleTitle(match.rule.kind, lang)))].join(", ");
  const reason = trFor(automodTr, lang)("reason", { rule: names });
  const windowMs = primary.kind === "flood"
    ? (primary.config as BotConfigs["flood"]).windowSeconds * 1000
    : primary.kind === "emoji"
      ? (primary.config as BotConfigs["emoji"]).windowSeconds * 1000
      : 10_000;
  const punishmentKey = `${guild.id}:${message.author.id}:${primary.kind}`;
  const attemptPunishment = punishment !== "none" && claimPunishment(punishmentKey, windowMs);
  let result = { action: "none" as Punishment, punishmentId: null as number | null, applied: false };
  if (attemptPunishment) result = await applyPunishment(client, guild, primary, message.author.id, reason, settings);
  if (attemptPunishment && !result.applied) releasePunishment(punishmentKey);
  const deleted = await deleteMessages(guild, [...burst.values()]);
  recordIncident({
    guildId: guild.id,
    engine: "bot",
    kind: primary.kind,
    userId: message.author.id,
    channelId: message.channelId,
    messageId: message.id,
    action: result.applied ? result.action : "none",
    detail: `${matches.map(match => match.evidence).join("; ")}${punishment !== "none" && !attemptPunishment ? "; повтор в окне" : ""}`,
    countMetric: !result.applied || result.action === "none",
  });
  logIncident({
    guildId: guild.id,
    userId: message.author.id,
    ruleTitle: names,
    source: "bot",
    action: result.applied ? result.action : "none",
    channelId: message.channelId,
    messageId: message.id,
    content: message.content,
    deleted,
    failed: attemptPunishment && !result.applied,
  });
}

export function registerAutomod(client: Client): void {
  if (registered) return;
  registered = true;
  on(client, Events.MessageCreate, "AUTOMOD", message => {
    if (!message.inGuild()) return;
    void locks(`${message.guild.id}:${message.author.id}`, () => handleMessage(client, message, false));
  });
  on(client, Events.MessageUpdate, "AUTOMOD:EDIT", (oldMessage, message) => {
    if (!message.inGuild() || message.author.bot) return;
    if (!oldMessage.partial && oldMessage.content === message.content) return;
    void locks(`${message.guild.id}:${message.author.id}`, () => handleMessage(client, message, true));
  });
  setInterval(pruneAutomodState, 10 * 60_000).unref();
  registerAutomodNative(client);
}

export function stopAutomod(): void {
  stopPendingNativeEvents();
}
