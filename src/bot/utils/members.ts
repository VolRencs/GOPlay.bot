import type { Guild, GuildMember, PartialGuildMember } from "discord.js";

import { logger } from "../../lib/logger.ts";
import { isMissingDiscordResource } from "../../lib/errors.ts";

const fetchMemberWith = (guild: Guild, userId: string, force: boolean, fallback: GuildMember | null = null): Promise<GuildMember | null> =>
  guild.members.fetch({ user: userId, force }).catch((error: unknown) => {
    if (isMissingDiscordResource(error, "member")) return null;
    logger.warn("[MEMBERS] Не удалось получить участника", guild.id, userId, error);
    return fallback;
  });

export const fetchMember = (guild: Guild, userId: string): Promise<GuildMember | null> => fetchMemberWith(guild, userId, false);

export const fetchMemberFresh = (guild: Guild, userId: string, fallback: GuildMember | null = null): Promise<GuildMember | null> => fetchMemberWith(guild, userId, true, fallback);

export const fetchMemberCached = async (guild: Guild, userId: string): Promise<GuildMember | null> =>
  guild.members.cache.get(userId) ?? fetchMember(guild, userId);

export function memberRoleIds(roles: Iterable<[string, { name: string }]>): { id: string }[] {
  return [...roles].filter(([, role]) => role.name !== "@everyone").map(([id]) => ({ id }));
}

/** Роли участника из кэша; null, если участник отсутствует или загружен частично (старого состояния нет). */
export function cachedMemberRoles(member: GuildMember | PartialGuildMember | null | undefined): string[] | null {
  return member && !member.partial ? [...member.roles.cache.keys()] : null;
}

type AuditChange = { key: string; old?: unknown; new?: unknown };

function auditRoleIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (typeof item === "string") return [item];
    if (item && typeof item === "object" && "id" in item && typeof (item as { id?: unknown }).id === "string") return [(item as { id: string }).id];
    return [];
  });
}

/** Точный diff ролей из записи аудита ($add/$remove), когда старое состояние участника неизвестно. */
export function roleDiffFromAudit(changes: readonly AuditChange[], guildId: string): { added: string[]; removed: string[] } {
  const added = new Set<string>();
  const removed = new Set<string>();
  for (const change of changes) {
    if (change.key !== "$add" && change.key !== "$remove") continue;
    const target = change.key === "$add" ? added : removed;
    for (const id of auditRoleIds(change.new)) if (id !== guildId) target.add(id);
  }
  return { added: [...added], removed: [...removed] };
}

export function memberRoleDiff(oldRoles: Iterable<string>, newRoles: Iterable<string>, guildId: string): { added: string[]; removed: string[] } {
  const before = new Set(oldRoles);
  const after = new Set(newRoles);
  return {
    added: [...after.difference(before)].filter(id => id !== guildId),
    removed: [...before.difference(after)].filter(id => id !== guildId),
  };
}
