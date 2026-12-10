import type { Guild, MessageReaction, PartialMessageReaction, PartialUser, User } from "discord.js";
import { normalizeEmojiText, sameEmojiValue } from "goemoji/discord";
import { count } from "../lib/perf.ts";
import { createKeyedLock } from "../lib/cache.ts";
import { cachedPanel, reactionPanel } from "./config-cache.ts";
import { fetchMember, fetchMemberFresh } from "./utils/members.ts";
import { selfRolesTr, guildLang } from "../lib/i18n/bot.ts";
import { logger } from "../lib/logger.ts";

const ROLE_LOCK_TIMEOUT_MS = 10_000;
const withRoleLock = createKeyedLock(ROLE_LOCK_TIMEOUT_MS);

async function applyPanelRole(guildId: string, panelId: number, roleId: string, guild: Guild, userId: string) {
  return withRoleLock(`${guildId}:${userId}`, async () => {
    // Role mutations return clones and do not update the guild cache, so force a REST read here.
    const fresh = await fetchMemberFresh(guild, userId, guild.members.cache.get(userId) ?? null);
    const panel = cachedPanel(guildId, panelId);
    const role = fresh?.guild.roles.cache.get(roleId);
    if (!fresh || !panel || !role || role.managed || !role.editable) return { text: selfRolesTr(guildLang(guildId), "roleUnavailable"), notify: true };
    const options = panel.options;
    if (!options.some(option => option.role_id === roleId)) return { text: selfRolesTr(guildLang(guildId), "roleUnavailable"), notify: true };
    const has = fresh.roles.cache.has(roleId);
    const action = panel.role_mode === "add" ? "add" : panel.role_mode === "remove" ? "remove" : has ? "remove" : "add";
    if ((action === "add" && has) || (action === "remove" && !has)) return { text: "", notify: false };
    if (action === "add" && !has && panel.role_limit > 0) {
      if (options.map(x => x.role_id).filter(id => fresh.roles.cache.has(id)).length >= panel.role_limit) return { text: selfRolesTr(guildLang(guildId), "roleLimitReached", { n: String(panel.role_limit) }), notify: true };
    }
    await fresh.roles[action](role);
    const text = action === "remove"
      ? selfRolesTr(guildLang(guildId), "roleRemoved", { role: role.name })
      : panel.notify_template.replaceAll("{role}", () => role.name);
    return { text, notify: Boolean(panel.notify_enabled) };
  });
}

export function applyPanelRoleSafe(guildId: string, panelId: number, roleId: string, guild: Guild, userId: string): Promise<{ text: string; notify: boolean }> {
  return applyPanelRole(guildId, panelId, roleId, guild, userId).catch((error: unknown) => {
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
  const author = user.partial ? await user.fetch().catch(() => null) : user;
  if (!author || author.bot) return;
  const guildId = reaction.message.guildId;
  if (!guildId) return;
  const panel = reactionPanel(guildId, reaction.message.id);
  if (!panel) return;
  const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  if (!message?.guild) return;
  const option = panel.options.find(o => samePanelEmoji(o.emoji, reaction.emoji.name, reaction.emoji.identifier));
  if (!option || (removing && panel.role_mode === "add")) return;
  const member = await fetchMember(message.guild, author.id);
  if (!member) return;
  if (removing) {
    await withRoleLock(`${message.guild.id}:${author.id}`, async () => {
      const fresh = await fetchMemberFresh(member.guild, member.id, member);
      const role = fresh?.guild.roles.cache.get(option.role_id);
      if (fresh && role?.editable && fresh.roles.cache.has(role.id)) {
        await fresh.roles.remove(role).catch((error: unknown) => logger.warn("[SELF-ROLES] Не удалось снять роль", message.guildId, option.role_id, error));
      }
    });
    return;
  }
  const result = await applyPanelRoleSafe(message.guild.id, panel.id, option.role_id, message.guild, author.id);
  if (result.notify) await member.send(result.text).catch(() => null);
}
