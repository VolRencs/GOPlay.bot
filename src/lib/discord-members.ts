import { createLimiter, ttlCacheAsync } from "./cache.ts";
import { discordFetch } from "./discord-api.ts";
import { logger } from "./logger.ts";

const memberDirectoryCache = ttlCacheAsync<string, Map<string, string>>(async guildId => {
  const names = new Map<string, string>();
  let after = "0";
  for (let page = 0; page < 10; page++) {
    const response = await discordFetch(`/guilds/${guildId}/members?limit=1000&after=${after}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Discord members request failed (${response.status})`);
    const batch = await response.json() as { user?: { id?: string; username?: string; global_name?: string | null }; nick?: string | null }[];
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const member of batch) {
      const user = member.user;
      if (user?.id) names.set(user.id, member.nick ?? user.global_name ?? user.username ?? user.id);
    }
    const last = batch.at(-1)?.user?.id;
    if (!last || last === after) break;
    after = last;
    if (batch.length < 1000) break;
  }
  return names;
}, 10 * 60_000);

const memberNameCache = ttlCacheAsync<string, string | null>(async key => {
  const separator = key.indexOf(":");
  const guildId = key.slice(0, separator);
  const userId = key.slice(separator + 1);
  const response = await discordFetch(`/guilds/${guildId}/members/${userId}`, { signal: AbortSignal.timeout(5000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Discord member request failed (${response.status})`);
  const member = await response.json() as { nick?: string | null; user?: { username?: string; global_name?: string | null } };
  return member.user ? member.nick ?? member.user.global_name ?? member.user.username ?? userId : null;
}, 5 * 60_000);
const memberNameLimiter = createLimiter(5);

export async function guildMemberNamesFor(guildId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  if (unique.length > 25) {
    try {
      const names = await memberDirectoryCache.get(guildId);
      return new Map(unique.flatMap(id => {
        const name = names.get(id);
        return name ? [[id, name] as const] : [];
      }));
    } catch (error) {
      logger.warn("[ACCESS] Не удалось получить список участников для имён", guildId, error);
      return new Map();
    }
  }
  const entries = await Promise.all(unique.map(id => memberNameLimiter(async () => {
    const name = await memberNameCache.get(`${guildId}:${id}`).catch(() => null);
    return [id, name] as const;
  })));
  return new Map(entries.filter((entry): entry is readonly [string, string] => entry[1] !== null));
}
