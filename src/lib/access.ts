import { allowedAdminIds, isAllowedAccount, resolveSession } from "./guild-access.ts";
import { logger } from "./logger.ts";
import { discordFetch } from "./discord-api.ts";
import { ttlCacheAsync } from "./cache.ts";

export type AccountAccess =
  | { authenticated: false; allowed: false; isAdmin: false }
  | { authenticated: true; discordId: string; image: string | null; allowed: boolean; isAdmin: boolean };

const avatarCache = ttlCacheAsync<string, string | null>(async discordId => {
  try {
    const response = await discordFetch(`/users/${discordId}`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const { avatar } = await response.json() as { avatar?: string | null };
    if (avatar) return `https://cdn.discordapp.com/avatars/${discordId}/${avatar}.${avatar.startsWith("a_") ? "gif" : "png"}?size=128`;
    return `https://cdn.discordapp.com/embed/avatars/${(BigInt(discordId) >> 22n) % 6n}.png`;
  } catch {
    return null;
  }
}, 5 * 60_000);

export async function accessFrom(resolved: Awaited<ReturnType<typeof resolveSession>>): Promise<AccountAccess> {
  if (!resolved) return { authenticated: false, allowed: false, isAdmin: false };
  const { discordAccount } = resolved;
  const allowed = isAllowedAccount(discordAccount);
  const isAdmin = Boolean(discordAccount && allowedAdminIds().includes(discordAccount.accountId));
  const freshImage = discordAccount ? await avatarCache.get(discordAccount.accountId) : null;
  return { authenticated: true, discordId: discordAccount?.accountId ?? "", image: freshImage, allowed, isAdmin };
}

export async function accountAccess(requestHeaders: Headers, resolved?: Awaited<ReturnType<typeof resolveSession>>): Promise<AccountAccess> {
  try { return await accessFrom(resolved === undefined ? await resolveSession(requestHeaders) : resolved); }
  catch (error) {
    logger.warn("[ACCESS] Не удалось определить доступ к панели", error);
    return { authenticated: false, allowed: false, isAdmin: false };
  }
}
