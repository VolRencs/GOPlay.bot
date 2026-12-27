import type { RequestEvent, RequestHandler } from "@sveltejs/kit";
import { hash } from "node:crypto";
import { auth } from "./auth.ts";
import { read, type ReadStatement } from "../db/typed.ts";
import { logger } from "./logger.ts";
import { createLimiter, ttlCacheAsync } from "./cache.ts";
import { BOT_TOKEN_ERROR } from "./constants.ts";
import { isSnowflake } from "./ids.ts";
import { DiscordRateLimitError, discordFetch, withRateLimitRetry } from "./discord-api.ts";
import { jsonError } from "./json.ts";
import { MAX_JSON_BYTES, parseContentLength } from "./http.ts";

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
  const allowedIds = allowedDiscordIds();
  return !allowedIds.length || Boolean(discordAccount && allowedIds.includes(discordAccount.accountId));
}
// Keyed by access-token hash: a relogin naturally replaces the cache entry.
type GuildCache = { guilds?: DiscordGuild[]; expiresAt: number; pending: Promise<DiscordGuild[]> | undefined; lastError?: unknown; errorExpiresAt?: number };
const guildCache = new Map<string, GuildCache>();
const cacheKey = (token: string) => hash("sha256", token, "hex");
const guildExists = read<Record<string, unknown>>("SELECT 1 FROM guilds WHERE id=?");
let discordAccountStmt: ReadStatement<{ id: string; accountId: string }> | null = null;
function discordAccountOf(userId: string) {
  discordAccountStmt ??= read<{ id: string; accountId: string }>("SELECT id, accountId FROM account WHERE userId=? AND providerId='discord'");
  return discordAccountStmt.get(userId);
}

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
async function discordAccountId(headers: Headers) {
  const session = await auth.api.getSession({ headers });
  const account = session?.user ? discordAccountOf(session.user.id) : undefined;
  if (!account) throw new Error("Discord account not linked");
  return account.id;
}
type AccessToken = Awaited<ReturnType<typeof auth.api.getAccessToken>>;
const TOKEN_CACHE_MS = 30_000;
const tokenCache = new Map<string, { promise: Promise<AccessToken>; expiresAt: number }>();
async function discordAccessToken(requestHeaders: Headers, accountId?: string): Promise<AccessToken> {
  const id = accountId ?? await discordAccountId(requestHeaders);
  const now = Date.now();
  const cached = tokenCache.get(id);
  if (cached && cached.expiresAt > now) return cached.promise;
  const promise = auth.api.getAccessToken({ body: { accountId: id }, headers: requestHeaders });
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
export async function discordGuilds(requestHeaders: Headers, accountId?: string) {
  const token = await discordAccessToken(requestHeaders, accountId);
  if (!token.accessToken) throw new DiscordAuthError("Discord access token missing");
  const key = cacheKey(token.accessToken), now = Date.now();
  for (const [k, e] of guildCache) if (k !== key && !e.pending && e.expiresAt < now) guildCache.delete(k);
  const existing = guildCache.get(key);
  if (existing?.guilds && existing.expiresAt > now) return existing.guilds;
  if (existing?.pending) return existing.pending;
  if (existing?.lastError && existing.errorExpiresAt && existing.errorExpiresAt > now) throw existing.lastError;
  const entry: GuildCache = existing ?? { expiresAt: 0, pending: undefined };
  const load = async () => {
    try {
      const guilds = await requestGuilds(token.accessToken);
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
export function canManageGuild(guild: DiscordGuild) {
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

export async function configuredGuilds(requestHeaders: Headers, accountId?: string): Promise<DashboardGuild[]> {
  const allowed = (await discordGuilds(requestHeaders, accountId)).filter(canManageGuild);
  if (!allowed.length) return [];
  let visible = allowed;
  try {
    const botGuilds = await botGuildsCache.get("bot");
    visible = allowed.filter(guild => botGuilds.has(guild.id));
  } catch {  }
  if (!visible.length) return [];
  const ids = visible.map(guild => guild.id);
  const configured = new Set(configuredGuildsStmt.all(JSON.stringify(ids)).map(row => row.id));
  return visible.filter(guild => configured.has(guild.id)).sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name, icon }) => ({ id, name, icon }));
}

type SessionUser = NonNullable<Awaited<ReturnType<typeof resolveSession>>>["user"];

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

function sameOriginUrl(value: string, request: Request): boolean {
  try {
    const actual = new URL(value).origin;
    const canonical = new URL(process.env.BETTER_AUTH_URL ?? request.url).origin;
    return actual === canonical;
  } catch { return false; }
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) return sameOriginUrl(origin, request);
  if (request.headers.get("sec-fetch-site") === "same-origin") return true;
  const referer = request.headers.get("referer");
  return referer !== null && sameOriginUrl(referer, request);
}

function mutationGate(request: Request): Response | null {
  if (!MUTATION_METHODS.has(request.method)) return null;
  if (!sameOrigin(request)) return jsonError("Запрос с другого источника отклонён.", 403);
  const declared = parseContentLength(request);
  if (declared.state === "invalid") return jsonError("Некорректный размер запроса.", 400);
  const hasBody = (declared.state === "valid" && declared.value > 0) || request.headers.has("transfer-encoding");
  if (BODY_METHODS.has(request.method) && hasBody) {
    const type = (request.headers.get("content-type") ?? "").split(";", 1)[0]!.trim().toLowerCase();
    if (type !== "application/json" && type !== "multipart/form-data") {
      return jsonError("Неподдерживаемый тип содержимого.", 415);
    }
    if (type === "application/json" && declared.state === "valid" && declared.value > MAX_JSON_BYTES) {
      return jsonError("Слишком большое тело запроса.", 413);
    }
  }
  return null;
}

const rateBuckets = new Map<string, { tokens: number; updatedAt: number }>();
function rateLimit(key: string, limit = 120, windowMs = 60_000): Response | null {
  const now = Date.now();
  const bucket = rateBuckets.get(key) ?? { tokens: limit, updatedAt: now };
  bucket.tokens = Math.min(limit, bucket.tokens + ((now - bucket.updatedAt) / windowMs) * limit);
  bucket.updatedAt = now;
  if (bucket.tokens < 1) {
    rateBuckets.set(key, bucket);
    return jsonError("Слишком много запросов. Подождите минуту.", 429, "rate_limited", { "retry-after": "60" });
  }
  bucket.tokens -= 1;
  rateBuckets.set(key, bucket);
  if (rateBuckets.size > 10_000) {
    for (const [id, entry] of rateBuckets) if (now - entry.updatedAt > 10 * 60_000) rateBuckets.delete(id);
    while (rateBuckets.size > 10_000) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest === undefined) break;
      rateBuckets.delete(oldest);
    }
  }
  return null;
}

function noStore(response: Response): Response {
  if (!response.headers.has("cache-control")) response.headers.set("cache-control", "no-store");
  return response;
}

export async function authorizeUpload(guildId: string, requestHeaders: Headers): Promise<Response | null> {
  const access = await authorize(guildId, requestHeaders);
  return access.ok ? null : jsonError(access.error, access.status, undefined, access.retryAfter ? { "retry-after": String(access.retryAfter) } : {});
}

export function guildRoute<P extends { guildId: string } = { guildId: string }>(
  handler: (request: Request, ctx: { guildId: string; user: SessionUser; discordAccount: DiscordAccount; params: Omit<P, "guildId"> }) => Response | Promise<Response>,
): RequestHandler {
  return async (event: RequestEvent) => {
    const request = event.request;
    try {
      const { guildId, ...rest } = event.params as unknown as P;
      const gate = mutationGate(request);
      if (gate) return noStore(gate);
      const access = await authorize(guildId, request.headers);
      if (!access.ok) return noStore(jsonError(access.error, access.status, undefined, access.retryAfter ? { "retry-after": String(access.retryAfter) } : {}));
      return noStore(await handler(request, { guildId, user: access.user, discordAccount: access.discordAccount, params: rest }));
    } catch (error) {
      logger.error("[API] Необработанная ошибка guild-маршрута", error);
      return noStore(jsonError("Внутренняя ошибка сервера.", 500, "internal"));
    }
  };
}

export function adminRoute<P extends Record<string, string> = Record<string, never>>(
  handler: (request: Request, params: P) => Response | Promise<Response>,
): RequestHandler {
  return async (event: RequestEvent) => {
    const request = event.request;
    try {
      const gate = await requireAdmin(request.headers);
      if (gate) return noStore(gate);
      const mutation = mutationGate(request);
      if (mutation) return noStore(mutation);
      const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
      const limited = rateLimit(`admin:${request.headers.get("x-real-ip") ?? forwarded ?? "local"}`);
      if (limited) return noStore(limited);
      return noStore(await handler(request, event.params as unknown as P));
    } catch (error) {
      logger.error("[API] Необработанная ошибка admin-маршрута", error);
      return noStore(jsonError("Внутренняя ошибка сервера.", 500, "internal"));
    }
  };
}

export async function resolveSession(requestHeaders: Headers) {
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session?.user) return null;
  return { requestHeaders, user: session.user, discordAccount: discordAccountOf(session.user.id) };
}

async function requireUser(requestHeaders: Headers) {
  const resolved = await resolveSession(requestHeaders);
  if (!resolved) return { ok: false as const, error: "Требуется авторизация.", status: 401 };
  const { user, discordAccount, requestHeaders: sessionHeaders } = resolved;
  if (!isAllowedAccount(discordAccount)) return { ok: false as const, error: "У этого аккаунта нет доступа к панели.", status: 403 };
  return { ok: true as const, user, discordAccount, requestHeaders: sessionHeaders };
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
  const limited = rateLimit(key);
  if (limited) return { ok: false as const, error: "Слишком много запросов. Подождите минуту.", status: 429, retryAfter: 60 };
  const running = authorizePending.get(key);
  if (running) return running;
  const request: Promise<AuthorizeResult> = (async () => {
    let remote: DiscordGuild[];
    try {
      remote = await discordGuilds(gate.requestHeaders, gate.discordAccount?.id);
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
    return { ok: true as const, user: gate.user, discordAccount: gate.discordAccount! };
  })().finally(() => {
    if (authorizePending.get(key) === request) authorizePending.delete(key);
  });
  authorizePending.set(key, request);
  return request;
}

export function requireBotToken(): Response | null {
  return process.env.DISCORD_TOKEN ? null : jsonError(BOT_TOKEN_ERROR, 503);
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
