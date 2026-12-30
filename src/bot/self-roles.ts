import { Events, type Client, type Guild, type MessageReaction, type PartialMessageReaction, type PartialUser, type User } from "discord.js";
import { normalizeEmojiText, sameEmojiValue } from "goemoji/discord";
import { count } from "../lib/perf.ts";
import { createKeyedLock } from "../lib/cache.ts";
import { fetchMemberFresh } from "./utils/members.ts";
import { selfRolesTr, guildLang } from "../lib/i18n.ts";
import { logger } from "../lib/logger.ts";
import { stmt } from "../db/statements.ts";
import { createVersionedCache, invalidateGuildCaches } from "../lib/settings-cache.ts";
import { on } from "./runtime/registry.ts";

const ROLE_LOCK_TIMEOUT_MS = 10_000;
const withRoleLock = createKeyedLock(ROLE_LOCK_TIMEOUT_MS);

async function applyPanelRole(guildId: string, panelId: number, roleId: string, guild: Guild, userId: string, intent?: "add" | "remove") {
  return withRoleLock(`${guildId}:${userId}`, async () => {
    // Role mutations return clones and do not update the guild cache, so force a REST read here.
    const fresh = await fetchMemberFresh(guild, userId, guild.members.cache.get(userId) ?? null);
    const panel = cachedPanel(guildId, panelId);
    const role = fresh?.guild.roles.cache.get(roleId);
    const lang = guildLang(guildId);
    if (!fresh || !panel || !role || role.managed || !role.editable) return { text: selfRolesTr(lang, "roleUnavailable"), notify: true };
    const options = panel.options;
    if (!options.some(option => option.role_id === roleId)) return { text: selfRolesTr(lang, "roleUnavailable"), notify: true };
    const has = fresh.roles.cache.has(roleId);
    const action = panel.role_mode === "add" ? "add" : panel.role_mode === "remove" ? "remove" : intent ?? (has ? "remove" : "add");
    if ((action === "add" && has) || (action === "remove" && !has)) return { text: "", notify: false };
    if (action === "add" && panel.role_limit > 0) {
      if (options.map(x => x.role_id).filter(id => fresh.roles.cache.has(id)).length >= panel.role_limit) return { text: selfRolesTr(lang, "roleLimitReached", { n: String(panel.role_limit) }), notify: true };
    }
    await fresh.roles[action](role);
    const text = action === "remove"
      ? selfRolesTr(lang, "roleRemoved", { role: role.name })
      : panel.notify_template.replaceAll("{role}", () => role.name);
    return { text, notify: Boolean(panel.notify_enabled) };
  });
}

export function applyPanelRoleSafe(guildId: string, panelId: number, roleId: string, guild: Guild, userId: string, intent?: "add" | "remove"): Promise<{ text: string; notify: boolean }> {
  return applyPanelRole(guildId, panelId, roleId, guild, userId, intent).catch((error: unknown) => {
    logger.warn("[SELF-ROLES] Не удалось обновить роль", guildId, panelId, roleId, error);
    return { text: selfRolesTr(guildLang(guildId), "roleUpdateFail"), notify: true };
  });
}

export function panelNotifies(guildId: string, panelId: number): boolean {
  return Boolean(cachedPanel(guildId, panelId)?.notify_enabled);
}

function samePanelEmoji(saved: string | null, name: string | null, identifier: string) { if (!saved) return normalizeEmojiText(name ?? "") === normalizeEmojiText("✅"); return sameEmojiValue(saved, name, identifier); }

export async function handleReaction(reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser, removing: boolean) {
  count("events.reaction");
  const guildId = reaction.message.guildId;
  if (!guildId) return;
  const panel = reactionPanel(guildId, reaction.message.id);
  if (!panel) return;
  const author = user.partial ? await user.fetch().catch(() => null) : user;
  if (!author || author.bot) return;
  const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  if (!message?.guild) return;
  const option = panel.options.find(o => samePanelEmoji(o.emoji, reaction.emoji.name, reaction.emoji.identifier));
  if (!option || (removing && panel.role_mode === "add")) return;
  const result = await applyPanelRoleSafe(message.guild.id, panel.id, option.role_id, message.guild, author.id, removing ? "remove" : "add");
  if (result.notify && !removing && result.text) await author.send(result.text).catch(() => null);
}

const guildOfPanelKey = (key: string) => key.slice(0, key.indexOf(":"));

type ReactionPanel = { id: number; role_mode: string; options: { role_id: string; emoji: string | null }[] };
const reactionPanelCache = createVersionedCache<string, Map<string, ReactionPanel>>({
  guildOf: guildId => guildId,
  load: (guildId) => {
    const panels = new Map<string, ReactionPanel>();
    for (const row of stmt.panelReactions.all(guildId)) {
      if (!row.message_id) continue;
      const panel = panels.getOrInsertComputed(row.message_id, () => ({ id: row.id, role_mode: row.role_mode, options: [] }));
      if (row.role_id !== null) panel.options.push({ role_id: row.role_id, emoji: row.emoji });
    }
    return panels;
  },
});

type CachedPanel = {
  role_limit: number;
  role_mode: string;
  notify_enabled: number;
  notify_template: string;
  options: { role_id: string; emoji: string | null }[];
};

const panelInfoCache = createVersionedCache<string, CachedPanel | null>({
  guildOf: guildOfPanelKey,
  load: (key) => {
    const separator = key.indexOf(":");
    const guildId = key.slice(0, separator);
    const panelId = Number(key.slice(separator + 1));
    const panel = stmt.panel.get(panelId, guildId);
    return panel ? { ...panel, options: stmt.panelOptionEmoji.all(panelId) } : null;
  },
});

function cachedPanel(guildId: string, panelId: number): CachedPanel | null {
  return panelInfoCache.get(`${guildId}:${panelId}`);
}

function reactionPanel(guildId: string, messageId: string): ReactionPanel | undefined {
  return reactionPanelCache.get(guildId).get(messageId);
}

export function purgeConfigCaches(guildId: string): void {
  invalidateGuildCaches(guildId);
}

export function registerSelfRoles(client: Client): void {
  on(client, Events.MessageReactionAdd, "REACTION_ADD", (reaction, user) => handleReaction(reaction, user, false));
  on(client, Events.MessageReactionRemove, "REACTION_REMOVE", (reaction, user) => handleReaction(reaction, user, true));
}
