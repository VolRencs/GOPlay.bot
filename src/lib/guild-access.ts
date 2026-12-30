import type { RequestHandler } from "@sveltejs/kit";
import { hash } from "node:crypto";
import { read } from "../db/database.ts";
import { discordAccountOf } from "../db/statements.ts";
import { logger } from "./logger.ts";
import { createLimiter, ttlCacheAsync } from "./cache.ts";
import { BOT_TOKEN_ERROR } from "./constants.ts";
import { isSnowflake } from "./ids.ts";
import { DiscordRateLimitError, discordFetch, withRateLimitRetry } from "./discord-api.ts";
import { routeHandler, guardMutation, takeRateLimit } from "./api-route.ts";
import { ApiError, jsonError } from "./json.ts";

type DiscordGuild = { id:string; permissions:string; owner:boolean; name:string; icon:string|null };
const manage=0x20n, admin=0x8n;
const envCache = new Map<string, { raw: string; values: string[] }>();
function envIdList(name: string): string[] {
  const raw = process.env[name] ?? "";
  const cached = envCache.get(name);
  if (cached?.raw === raw) return cached.values;
  const values = raw.split(",").map(id => id.trim()).filter(Boolean);
  envCache.set(name, { raw, values });
  return values;
}
// Single source of truth for dashboard access; every entry point uses this predicate.
function allowedDiscordIds(): string[] { return envIdList("DASHBOARD_ALLOWED_DISCORD_IDS"); }
export function allowedAdminIds(): string[] { return envIdList("ADMIN_DISCORD_IDS"); }
export function isAllowedAccount(discordAccount: { accountId: string } | undefined | null): boolean {
  if (!discordAccount) return false;
  const allowedIds = allowedDiscordIds();
  return !allowedIds.length || allowedIds.includes(discordAccount.accountId);
}
// Keyed by access-token hash: a relogin naturally replaces the cache entry.
type GuildCache = { guilds?: DiscordGuild[]; expiresAt: number; pending: Promise<DiscordGuild[]> | undefined; lastError?: unknown; errorExpiresAt?: number };
const guildCache = new Map<string, GuildCache>();
const cacheKey = (token: string) => hash("sha256", token, "hex");
const guildExists = read<Record<string, unknown>>("SELECT 1 FROM guilds WHERE id=?");
class DiscordAuthError extends Error {}

async function requestGuilds(accessToken: string, retry = true): Promise<DiscordGuild[]> {
  return withRateLimitRetry<DiscordGuild[]>(
    await fetch("https://discord.com/api/users/@me/guilds", { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(15_000) }),
    retry,
    (settled) => {
      if (!settled.ok) throw new Error(`Discord guilds request failed (${settled.status})`);
      return settled.json() as Promise<DiscordGuild[]>;
    },
    () => requestGuilds(accessToken, false),
  );
}
async function authApi() {
  const { auth } = await import("./auth.ts");
  return auth.api;
}
async function discordAccountId(headers: Headers) {
  const api = await authApi();
  const session = await api.getSession({ headers });
  const account = session?.user ? discordAccountOf(session.user.id) : undefined;
  if (!account) throw new Error("Discord account not linked");
  return account.id;
}
type AccessToken = { accessToken?: string | null | undefined; accessTokenExpiresAt?: Date | null | undefined };
const TOKEN_CACHE_MS = 30_000;
const tokenCache = new Map<string, { promise: Promise<AccessToken>; expiresAt: number }>();
async function discordAccessToken(requestHeaders: Headers, accountId?: string): Promise<AccessToken> {
  const id = accountId ?? await discordAccountId(requestHeaders);
  const now = Date.now();
  const cached = tokenCache.get(id);
  if (cached && cached.expiresAt > now) return cached.promise;
  const api = await authApi();
  const promise = api.getAccessToken({ body: { accountId: id }, headers: requestHeaders });
  const entry = { promise, expiresAt: now + TOKEN_CACHE_MS };
  tokenCache.set(id, entry);
  if (tokenCache.size > 500) for (const [key, value] of tokenCache) if (value.expiresAt <= now) tokenCache.delete(key);
  promise.then(token => {
    if (!token.accessToken) { if (tokenCache.get(id) === entry) tokenCache.delete(id); return; }
    const expires = token.accessTokenExpiresAt?.getTime();
    if (typeof expires === "number") {
      entry.expiresAt = Math.min(entry.expiresAt, expires - 5_000);
      if (entry.expiresAt <= Date.now() && tokenCache.get(id) === entry) tokenCache.delete(id);
    }
  }, () => { if (tokenCache.get(id) === entry) tokenCache.delete(id); });
  return promise;
}
async function discordGuilds(requestHeaders: Headers, accountId?: string) {
  const token = await discordAccessToken(requestHeaders, accountId);
  const accessToken = token.accessToken;
  if (!accessToken) throw new DiscordAuthError("Discord access token missing");
  const key = cacheKey(accessToken), now = Date.now();
  if (guildCache.size > 100) for (const [k, e] of guildCache) if (k !== key && !e.pending && e.expiresAt < now) guildCache.delete(k);
  const existing = guildCache.get(key);
  if (existing?.guilds && existing.expiresAt > now) return existing.guilds;
  if (existing?.pending) return existing.pending;
  if (existing?.lastError && existing.errorExpiresAt && existing.errorExpiresAt > now) throw existing.lastError;
  const entry: GuildCache = existing ?? { expiresAt: 0, pending: undefined };
  const load = async () => {
    try {
      const guilds = await requestGuilds(accessToken);
      entry.guilds = guilds; entry.expiresAt = Date.now() + 60_000;
      delete entry.lastError; delete entry.errorExpiresAt;
      return guilds;
    } catch (error) {
      entry.lastError = error;
      entry.errorExpiresAt = Date.now() + 5_000 + Math.random() * 10_000;
      throw error;
    } finally { entry.pending = undefined; }
  };
  entry.pending = load(); guildCache.set(key, entry);
  return entry.pending;
}
function canManageGuild(guild: DiscordGuild) {
  if (guild.owner) return true;
  try { return (BigInt(guild.permissions) & (manage | admin)) !== 0n; }
  catch { return false; }
}

export type DashboardGuild = { id: string; name: string; icon: string | null };

const configuredGuildsStmt = read<{ id: string }>("SELECT id FROM guilds WHERE id IN (SELECT value FROM json_each(?))");
const botGuildsCache = ttlCacheAsync<string, Set<string>>(async () => {
  const response = await discordFetch("/users/@me/guilds");
  if (!response.ok) throw new Error(`Discord bot guilds request failed (${response.status})`);
  const rows = await response.json() as { id?: unknown }[];
  return new Set(rows.flatMap(row => typeof row.id === "string" ? [row.id] : []));
}, 60_000);

export function invalidateBotGuildsCache(): void {
  botGuildsCache.delete("bot");
}

export async function configuredGuilds(requestHeaders: Headers, accountId?: string): Promise<DashboardGuild[]> {
  const allowed = (await discordGuilds(requestHeaders, accountId)).filter(canManageGuild);
  if (!allowed.length) return [];
  const botGuilds = await botGuildsCache.get("bot");
  const visible = allowed.filter(guild => botGuilds.has(guild.id));
  if (!visible.length) return [];
  const ids = visible.map(guild => guild.id);
  const configured = new Set(configuredGuildsStmt.all(JSON.stringify(ids)).map(row => row.id));
  return visible.filter(guild => configured.has(guild.id)).sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name, icon }) => ({ id, name, icon }));
}

type SessionUser = NonNullable<Awaited<ReturnType<typeof resolveSession>>>["user"];

function accessErrorResponse(access: { error: string; status: number; retryAfter?: number }): Response {
  return jsonError(access.error, access.status, undefined, access.retryAfter ? { "retry-after": String(access.retryAfter) } : {});
}

export async function authorizeUpload(guildId: string, requestHeaders: Headers): Promise<Response | null> {
  const access = await authorize(guildId, requestHeaders);
  return access.ok ? null : accessErrorResponse(access);
}

type GuildRouteDeps = { authorize?: (guildId: string, requestHeaders: Headers) => Promise<AuthorizeResult> };

export function guildRoute<P extends { guildId: string } = { guildId: string }>(
  handler: (request: Request, ctx: { guildId: string; user: SessionUser; discordAccount: DiscordAccount; params: Omit<P, "guildId"> }) => Response | Promise<Response>,
  deps: GuildRouteDeps = {},
): RequestHandler {
  const authorizeImpl = deps.authorize ?? authorize;
  return routeHandler<{ guildId: string; user: SessionUser; discordAccount: DiscordAccount; params: Omit<P, "guildId"> }>({
    resolve: async event => {
      const { guildId, ...rest } = event.params as unknown as P;
      const gate = guardMutation(event.request);
      if (gate) return gate;
      const access = await authorizeImpl(guildId, event.request.headers);
      if (!access.ok) return accessErrorResponse(access);
      return { guildId, user: access.user, discordAccount: access.discordAccount, params: rest };
    },
    handler,
    errorLog: "[API] Необработанная ошибка guild-маршрута",
  });
}

type AdminRouteDeps = { requireAdmin?: (requestHeaders: Headers) => Promise<Response | null> };

export function adminRoute<P extends Record<string, string> = Record<string, never>>(
  handler: (request: Request, params: P) => Response | Promise<Response>,
  deps: AdminRouteDeps = {},
): RequestHandler {
  const adminCheck = deps.requireAdmin ?? requireAdmin;
  return routeHandler<{ params: P }>({
    resolve: async event => {
      const request = event.request;
      const gate = await adminCheck(request.headers);
      if (gate) return gate;
      const mutation = guardMutation(request);
      if (mutation) return mutation;
      const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
      const limited = takeRateLimit(`admin:${request.headers.get("x-real-ip") ?? forwarded ?? "local"}`);
      if (limited) return limited;
      return { params: event.params as unknown as P };
    },
    handler: (request, ctx) => handler(request, ctx.params),
    errorLog: "[API] Необработанная ошибка admin-маршрута",
  });
}

export async function resolveSession(requestHeaders: Headers) {
  const api = await authApi();
  const session = await api.getSession({ headers: requestHeaders });
  if (!session?.user) return null;
  return { requestHeaders, user: session.user, discordAccount: discordAccountOf(session.user.id) };
}

async function requireUser(requestHeaders: Headers) {
  const resolved = await resolveSession(requestHeaders);
  if (!resolved) return { ok: false as const, error: "Требуется авторизация.", status: 401 };
  const { user, discordAccount } = resolved;
  if (!discordAccount || !isAllowedAccount(discordAccount)) return { ok: false as const, error: "У этого аккаунта нет доступа к панели.", status: 403 };
  return { ok: true as const, user, discordAccount };
}

async function requireAdmin(requestHeaders: Headers): Promise<Response | null> {
  const resolved = await resolveSession(requestHeaders);
  if (!resolved) return jsonError("Требуется авторизация.", 401);
  const accountId = resolved.discordAccount?.accountId;
  if (!allowedAdminIds().includes(accountId ?? "")) return jsonError("Админ-панель доступна только владельцу бота.", 403);
  return null;
}

function accessError(error: unknown) {
  if (error instanceof DiscordAuthError) return { ok: false as const, error: "Сессия Discord истекла. Войдите через Discord снова.", status: 403 };
  if (error instanceof DiscordRateLimitError) return { ok: false as const, error: "Discord временно ограничил запросы. Подождите несколько секунд и обновите страницу.", status: 429, retryAfter: Math.max(1, Math.ceil(error.retryAfterMs / 1000)) };
  return { ok: false as const, error: "Не удалось проверить доступ Discord. Обновите страницу; если ошибка повторится, войдите через Discord снова.", status: 403 };
}

type DiscordAccount = NonNullable<ReturnType<typeof discordAccountOf>>;
type AuthorizeResult = { ok: true; user: SessionUser; discordAccount: DiscordAccount } | { ok: false; error: string; status: number; retryAfter?: number };
const authorizePending = new Map<string, Promise<AuthorizeResult>>();

async function authorize(guildId: string, requestHeaders: Headers): Promise<AuthorizeResult> {
  const gate = await requireUser(requestHeaders);
  if (!gate.ok) return gate;
  if (!isSnowflake(guildId)) return { ok: false as const, error: "Некорректный сервер.", status: 404 };
  const key = `${gate.user.id}:${guildId}`;
  const limited = takeRateLimit(key);
  if (limited) return { ok: false as const, error: "Слишком много запросов. Подождите минуту.", status: 429, retryAfter: 60 };
  const running = authorizePending.get(key);
  if (running) return running;
  const request: Promise<AuthorizeResult> = (async () => {
    let remote: DiscordGuild[];
    try {
      remote = await discordGuilds(requestHeaders, gate.discordAccount.id);
    } catch (error) {
      logger.warn("[WARN] Discord guild access failed", error);
      return accessError(error);
    }
    const guild = remote.find(x => x.id === guildId);
    if (!guild || !canManageGuild(guild)) return { ok: false as const, error: "У вас нет права «Управление сервером» на этом сервере.", status: 403 };
    if (!guildExists.get(guildId)) return { ok: false as const, error: "Сервер не настроен.", status: 404 };
    try {
      const botGuilds = await botGuildsCache.get("bot");
      if (!botGuilds.has(guildId)) return { ok: false as const, error: "Бот не находится на этом сервере.", status: 404 };
    } catch (error) {
      logger.warn("[ACCESS] Не удалось проверить присутствие бота на сервере", guildId, error);
      return { ok: false as const, error: "Не удалось проверить доступ к серверу. Повторите позже.", status: 503 };
    }
    return { ok: true as const, user: gate.user, discordAccount: gate.discordAccount };
  })().finally(() => {
    if (authorizePending.get(key) === request) authorizePending.delete(key);
  });
  authorizePending.set(key, request);
  return request;
}

export const hasBotToken = (): boolean => Boolean(process.env.DISCORD_TOKEN);

export function assertBotToken(): void {
  if (!hasBotToken()) throw new ApiError(503, BOT_TOKEN_ERROR);
}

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

export async function accountAccess(resolved: Awaited<ReturnType<typeof resolveSession>>): Promise<AccountAccess> {
  try { return await accessFrom(resolved); }
  catch (error) {
    logger.warn("[ACCESS] Не удалось определить доступ к панели", error);
    return { authenticated: false, allowed: false, isAdmin: false };
  }
}
