import { ttlCacheAsync } from "./cache.ts";
import { BOT_TOKEN_ERROR, SERVER_FALLBACK_NAME } from "./constants.ts";
import { assignableRoles, discordFetch } from "./discord-api.ts";
import { ApiError } from "./json.ts";
import { assertBotToken } from "./guild-access.ts";
import { logger } from "./logger.ts";
import type { ChannelKind, ResourcesGet } from "../contracts/dashboard.ts";

type GuildChannel = { id: string; name: string; type: number; position: number };
type GuildRole = { id: string; name: string; managed: boolean; position: number };

type GuildResourceSnapshot = {
  channels: GuildChannel[];
  roles: GuildRole[];
  botRoleIds: Set<string> | null;
};

type GuildResourceFetcher = (path: string) => Promise<Response>;

type ResourceValidation =
  | { ok: true }
  | { ok: false; error: string; status: 400 | 502 | 503 };

type ChannelSpec = {
  ids: readonly unknown[];
  types?: readonly number[];
};

type RoleSpec = {
  ids: readonly unknown[];
  assignable?: boolean;
};

type ResourceSpec = {
  channels?: ChannelSpec;
  roles?: RoleSpec;
};

export const CHANNEL_TYPES = {
  text: [0, 5],
  voice: [2, 13],
  category: [4],
} as const;

const CACHE_TTL = 60_000;

type IdList = { ok: true; ids: string[] } | { ok: false };

function uniqueIds(ids: readonly unknown[]): IdList {
  const unique = new Set<string>();
  for (const id of ids) {
    if (id === null || id === undefined || id === "") continue;
    if (typeof id !== "string") return { ok: false };
    unique.add(id);
  }
  return { ok: true, ids: [...unique] };
}

const hasAnyId = (ids: readonly unknown[] = []): boolean =>
  ids.some(id => id !== null && id !== undefined && id !== "");

function discordError(message: string): ResourceValidation {
  return { ok: false, error: message, status: 502 };
}

export async function loadGuildResourceSnapshot(
  guildId: string,
  fetcher: GuildResourceFetcher = discordFetch,
): Promise<GuildResourceSnapshot> {
  const botUserId = process.env.DISCORD_CLIENT_ID;
  const memberRequest = botUserId
    ? fetcher(`/guilds/${guildId}/members/${botUserId}`).catch(() => null)
    : Promise.resolve(null);
  const [channelsResponse, rolesResponse, memberResponse] = await Promise.all([
    fetcher(`/guilds/${guildId}/channels`),
    fetcher(`/guilds/${guildId}/roles`),
    memberRequest,
  ]);
  if (!channelsResponse.ok || !rolesResponse.ok) {
    throw new Error(`Discord guild resources request failed (${channelsResponse.status}/${rolesResponse.status})`);
  }
  const channels = await channelsResponse.json() as GuildChannel[];
  const roles = await rolesResponse.json() as GuildRole[];
  let botRoleIds: Set<string> | null = null;
  if (memberResponse?.ok) {
    const member = await memberResponse.json() as { roles?: unknown };
    if (Array.isArray(member.roles)) botRoleIds = new Set(member.roles.filter((id): id is string => typeof id === "string"));
  }
  return { channels, roles, botRoleIds };
}

export function validateSnapshot(
  snapshot: GuildResourceSnapshot,
  guildId: string,
  spec: ResourceSpec,
): ResourceValidation {
  const channelIds = uniqueIds(spec.channels?.ids ?? []);
  if (!channelIds.ok) return { ok: false, error: "Некорректный идентификатор канала.", status: 400 };
  if (channelIds.ids.length) {
    const byId = new Map(snapshot.channels.map(channel => [channel.id, channel]));
    const allowedTypes = spec.channels?.types;
    for (const id of channelIds.ids) {
      const channel = byId.get(id);
      if (!channel) return { ok: false, error: "Канал не найден на этом сервере.", status: 400 };
      if (allowedTypes && !allowedTypes.includes(channel.type)) {
        return { ok: false, error: "Выбран канал неподходящего типа.", status: 400 };
      }
    }
  }

  const roleIds = uniqueIds(spec.roles?.ids ?? []);
  if (!roleIds.ok) return { ok: false, error: "Некорректный идентификатор роли.", status: 400 };
  if (roleIds.ids.length) {
    const byId = new Map(snapshot.roles.map(role => [role.id, role]));
    for (const id of roleIds.ids) {
      const role = byId.get(id);
      if (!role) return { ok: false, error: "Роль не найдена на этом сервере.", status: 400 };
      if (id === guildId || role.name === "@everyone") {
        return { ok: false, error: "Нельзя выбрать роль @everyone.", status: 400 };
      }
    }
    if (spec.roles?.assignable) {
      if (!snapshot.botRoleIds) {
        return { ok: false, error: "Не удалось определить роль бота на сервере.", status: 502 };
      }
      const assignable = new Set(assignableRoles(snapshot.roles, snapshot.botRoleIds).map(role => role.id));
      for (const id of roleIds.ids) {
        if (!assignable.has(id)) {
          return { ok: false, error: "Некоторые роли выше роли бота — их нельзя выдавать.", status: 400 };
        }
      }
    }
  }

  return { ok: true };
}

export function createGuildResourceValidator(fetcher: GuildResourceFetcher = discordFetch) {
  const cache = ttlCacheAsync<string, GuildResourceSnapshot>(
    guildId => loadGuildResourceSnapshot(guildId, fetcher),
    CACHE_TTL,
  );

  return {
    snapshot(guildId: string): Promise<GuildResourceSnapshot> {
      return cache.get(guildId);
    },
    async validate(guildId: string, spec: ResourceSpec): Promise<ResourceValidation> {
      const needsSnapshot = hasAnyId(spec.channels?.ids) || hasAnyId(spec.roles?.ids);
      if (!needsSnapshot) return { ok: true };
      if (!process.env.DISCORD_TOKEN) {
        return { ok: false, error: BOT_TOKEN_ERROR, status: 503 };
      }
      let snapshot: GuildResourceSnapshot;
      try {
        snapshot = await cache.get(guildId);
      } catch {
        return discordError("Не удалось проверить ресурсы Discord. Попробуйте позже.");
      }
      return validateSnapshot(snapshot, guildId, spec);
    },
  };
}

const defaultValidator = createGuildResourceValidator();

export const guildResourceSnapshot = defaultValidator.snapshot;
export const validateResources = defaultValidator.validate;

export async function ensureResources(guildId: string, ...specs: ResourceSpec[]): Promise<void> {
  for (const spec of specs) {
    const result = await validateResources(guildId, spec);
    if (!result.ok) throw new ApiError(result.status, result.error);
  }
}

export function assignableGuildRoles(snapshot: GuildResourceSnapshot): GuildRole[] | null {
  if (!snapshot.botRoleIds) return null;
  return assignableRoles(snapshot.roles, snapshot.botRoleIds);
}

type DiscordEmoji = { id: string | null; name: string | null; animated: boolean };
type DiscordGuildSummary = { name?: string; icon?: string | null; approximate_member_count?: number; approximate_presence_count?: number };

async function loadGuildEmojis(guildId: string): Promise<DiscordEmoji[]> {
  const response = await discordFetch(`/guilds/${guildId}/emojis`);
  if (response.ok) return await response.json() as DiscordEmoji[];
  logger.warn("[RESOURCES] Не удалось получить эмодзи сервера", guildId, response.status);
  return [];
}

async function loadGuildSummary(guildId: string): Promise<DiscordGuildSummary> {
  const response = await discordFetch(`/guilds/${guildId}?with_counts=true`);
  if (!response.ok) {
    logger.warn("[RESOURCES] Не удалось получить данные сервера", guildId, response.status);
    return {};
  }
  return await response.json() as DiscordGuildSummary;
}

async function loadResourcesView(guildId: string): Promise<ResourcesGet> {
  const [snapshot, emojiRows, guild] = await Promise.all([
    guildResourceSnapshot(guildId),
    loadGuildEmojis(guildId),
    loadGuildSummary(guildId),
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
  const emojis = emojiRows
    .filter(emoji => emoji.id && emoji.name)
    .map(emoji => ({ id: emoji.id!, name: emoji.name!, animated: emoji.animated, value: `<${emoji.animated ? "a" : ""}:${emoji.name!}:${emoji.id!}>` }));
  return {
    channels,
    voiceChannels,
    categories,
    roles,
    emojis,
    server: { name: guild.name ?? SERVER_FALLBACK_NAME, icon: guild.icon ?? null },
    stats: { members: guild.approximate_member_count ?? null, online: guild.approximate_presence_count ?? null },
  };
}

const resourcesCache = ttlCacheAsync<string, ResourcesGet>(loadResourcesView, 60_000);

export async function getGuildResourcesView(guildId: string): Promise<ResourcesGet> {
  assertBotToken();
  try {
    return await resourcesCache.get(guildId);
  } catch (error) {
    logger.warn("[RESOURCES] Не удалось получить данные сервера", guildId, error);
    throw new ApiError(502, "Не удалось получить данные сервера. Убедитесь, что бот всё ещё на сервере.");
  }
}
