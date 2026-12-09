import { PermissionFlagsBits, type GuildMember } from "discord.js";
import type { AutomodSettings } from "../../lib/automod/rules.ts";

export function isExemptMember(member: GuildMember, settings: AutomodSettings): boolean {
  if (member.user.bot) return true;
  if (member.id === member.guild.ownerId) return true;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  if (settings.exemptModerators && (member.permissions.has(PermissionFlagsBits.ManageMessages) || member.permissions.has(PermissionFlagsBits.ModerateMembers))) return true;
  return settings.exemptRoleIds.some(roleId => member.roles.cache.has(roleId));
}

export function isExemptChannel(channelId: string, settings: AutomodSettings): boolean {
  return settings.exemptChannelIds.includes(channelId);
}
