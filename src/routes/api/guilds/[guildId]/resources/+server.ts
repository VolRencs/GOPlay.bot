import { guildRoute, requireBotToken } from "#lib/guild-access.ts";
import { discordFetch } from "#lib/discord-api.ts";
import { json, jsonError } from "#lib/json.ts";
import { SERVER_FALLBACK_NAME } from "#lib/constants.ts";
import { ttlCacheAsync } from "#lib/cache.ts";
import { assignableGuildRoles, CHANNEL_TYPES, guildResourceSnapshot } from "#lib/guild-resources.ts";
import type { ChannelKind, ResourcesGet } from "#contracts/dashboard.ts";

type DiscordEmoji = { id: string | null; name: string | null; animated: boolean };

const ttl = 60_000;

const resourceCache = ttlCacheAsync<string, ResourcesGet>(loadResources, ttl);

async function loadResources(guildId: string): Promise<ResourcesGet> {
  const [snapshot, emojisResponse, guildResponse] = await Promise.all([
    guildResourceSnapshot(guildId),
    discordFetch(`/guilds/${guildId}/emojis`),
    discordFetch(`/guilds/${guildId}?with_counts=true`),
  ]);

  const sortedChannels = snapshot.channels.toSorted((a, b) => a.position - b.position);
  const listChannels = (types: readonly number[], kind: ChannelKind): ResourcesGet["channels"] =>
    sortedChannels.filter(channel => types.includes(channel.type)).map(({ id, name }) => ({ id, name, kind }));
  const channels = listChannels(CHANNEL_TYPES.text, "text");
  const voiceChannels = listChannels(CHANNEL_TYPES.voice, "voice");
  const categories = listChannels(CHANNEL_TYPES.category, "category");
  const assignable = assignableGuildRoles(snapshot);
  if (!assignable) throw new Error("Не удалось определить роль бота на сервере");
  const roles = assignable.filter(role => role.name !== "@everyone").sort((a, b) => b.position - a.position).map(({ id, name }) => ({ id, name }));
  const emojis = emojisResponse.ok ? (await emojisResponse.json() as DiscordEmoji[]).filter(emoji => emoji.id && emoji.name).map(emoji => ({ id: emoji.id!, name: emoji.name!, animated: emoji.animated, value: `<${emoji.animated ? "a" : ""}:${emoji.name!}:${emoji.id!}>` })) : [];
  const guild = guildResponse.ok ? await guildResponse.json() as { name?: string; icon?: string | null; approximate_member_count?: number; approximate_presence_count?: number } : {};
  return { channels, voiceChannels, categories, roles, emojis, server: { name: guild.name ?? SERVER_FALLBACK_NAME, icon: guild.icon ?? null }, stats: { members: guild.approximate_member_count ?? null, online: guild.approximate_presence_count ?? null } };
}

export const GET = guildRoute(async (_, { guildId }) => {
  const noToken = requireBotToken();
  if (noToken) return noToken;
  try { return json(await resourceCache.get(guildId)); }
  catch { return jsonError("Не удалось получить данные сервера. Убедитесь, что бот всё ещё на сервере.", 502); }
});
