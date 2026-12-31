import type { RequestEvent, RequestHandler } from "@sveltejs/kit";
import { MAX_JSON_BYTES, parseContentLength } from "./http.ts";
import { ApiError, jsonError } from "./json.ts";
import { logger } from "./logger.ts";
import { trimMap } from "./cache.ts";

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

function canonicalOrigin(): string {
  const origin = URL.parse(process.env.BETTER_AUTH_URL ?? "")?.origin;
  if (!origin) throw new ApiError(503, "BETTER_AUTH_URL не настроен.");
  return origin;
}

function sameOriginUrl(value: string): boolean {
  const actual = URL.parse(value)?.origin;
  return Boolean(actual && actual === canonicalOrigin());
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) return sameOriginUrl(origin);
  if (request.headers.get("sec-fetch-site") === "same-origin") return true;
  const referer = request.headers.get("referer");
  return referer !== null && sameOriginUrl(referer);
}

/** Rejects cross-origin mutations and unsupported/oversized request bodies. */
export function guardMutation(request: Request): Response | null {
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
const RATE_LIMIT = 120;
const RATE_WINDOW_MS = 60_000;
export const RATE_LIMIT_ERROR = { message: "Слишком много запросов. Подождите минуту.", retryAfter: 60 } as const;

/** Token-bucket limiter shared by guild and admin routes. */
export function takeRateLimit(key: string): Response | null {
  const now = Date.now();
  const bucket = rateBuckets.get(key) ?? { tokens: RATE_LIMIT, updatedAt: now };
  bucket.tokens = Math.min(RATE_LIMIT, bucket.tokens + ((now - bucket.updatedAt) / RATE_WINDOW_MS) * RATE_LIMIT);
  bucket.updatedAt = now;
  if (bucket.tokens < 1) {
    rateBuckets.set(key, bucket);
    return jsonError(RATE_LIMIT_ERROR.message, 429, undefined, { "retry-after": String(RATE_LIMIT_ERROR.retryAfter) });
  }
  bucket.tokens -= 1;
  rateBuckets.set(key, bucket);
  if (rateBuckets.size > 10_000) {
    for (const [id, entry] of rateBuckets) if (now - entry.updatedAt > 10 * 60_000) rateBuckets.delete(id);
    trimMap(rateBuckets, 10_000);
  }
  return null;
}

function noStore(response: Response): Response {
  if (!response.headers.has("cache-control")) response.headers.set("cache-control", "no-store");
  return response;
}

type RouteHandlerOptions<C> = {
  resolve: (event: RequestEvent) => Promise<Response | C> | Response | C;
  handler: (request: Request, ctx: C) => Response | Promise<Response>;
  errorLog?: string;
};

/** Shared JSON error adapter for route wrappers. */
export function routeHandler<C>(options: RouteHandlerOptions<C>): RequestHandler {
  return async event => {
    const request = event.request;
    try {
      const resolved = await options.resolve(event);
      if (resolved instanceof Response) return noStore(resolved);
      return noStore(await options.handler(request, resolved));
    } catch (error) {
      if (error instanceof ApiError) return noStore(jsonError(error.message, error.status, error.code));
      logger.error(options.errorLog ?? "[API] Необработанная ошибка маршрута", error);
      return noStore(jsonError("Внутренняя ошибка сервера.", 500, "internal"));
    }
  };
}
