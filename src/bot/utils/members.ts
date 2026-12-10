import type { Guild, GuildMember } from "discord.js";

import { logger } from "../../lib/logger.ts";
import { isMissingDiscordResource } from "../../lib/errors.ts";

const fetchMemberWith = (guild: Guild, userId: string, force: boolean): Promise<GuildMember | null> =>
  guild.members.fetch({ user: userId, force }).catch((error: unknown) => {
    if (!isMissingDiscordResource(error, "member")) logger.warn("[MEMBERS] Не удалось получить участника", guild.id, userId, error);
    return null;
  });

export const fetchMember = (guild: Guild, userId: string): Promise<GuildMember | null> => fetchMemberWith(guild, userId, false);

export const fetchMemberFresh = (guild: Guild, userId: string): Promise<GuildMember | null> => fetchMemberWith(guild, userId, true);

export const fetchMemberCached = async (guild: Guild, userId: string): Promise<GuildMember | null> =>
  guild.members.cache.get(userId) ?? fetchMember(guild, userId);

export function memberRoleIds(roles: Iterable<[string, { name: string }]>): { id: string }[] {
  return [...roles].filter(([, role]) => role.name !== "@everyone").map(([id]) => ({ id }));
}

export function memberRoleDiff(oldRoles: Iterable<string>, newRoles: Iterable<string>, guildId: string): { added: string[]; removed: string[] } {
  const before = new Set(oldRoles);
  const after = new Set(newRoles);
  return {
    added: [...after.difference(before)].filter(id => id !== guildId),
    removed: [...before.difference(after)].filter(id => id !== guildId),
  };
}
