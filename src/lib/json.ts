const DEFAULT_ERROR_CODES: Record<number, string> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  413: "payload_too_large",
  415: "unsupported_media_type",
  429: "rate_limited",
  500: "internal",
  502: "bad_gateway",
  503: "unavailable",
};

export function json<T>(data: T, init?: ResponseInit): Response {
  return Response.json(data, init);
}

export const jsonError = (message: string, status = 400, code = DEFAULT_ERROR_CODES[status] ?? "error", headers: Record<string, string> = {}): Response =>
  Response.json({ error: message, code }, { status, headers: { "cache-control": "no-store", ...headers } });

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as T | null;
    return parsed === null ? fallback : parsed;
  } catch { return fallback; }
}

export function parseFlag(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value === true || value === 1 || value === "true";
}

export function parseStringArray(raw: string | null | undefined): string[] {
  const parsed = safeJson<unknown>(raw, []);
  return Array.isArray(parsed) ? parsed.filter(value => typeof value === "string") : [];
}

export function stableJson(value: unknown, sortArrays = false): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) {
    const items = value.map(item => stableJson(item, sortArrays));
    return `[${(sortArrays ? items.toSorted() : items).join(",")}]`;
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v, sortArrays)}`).join(",")}}`;
}

export const asString = (value: unknown, fallback = ""): string => typeof value === "string" ? value : fallback;
export const asNumber = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) ? value : fallback;
export const asBoolean = (value: unknown, fallback: boolean): boolean => typeof value === "boolean" ? value : fallback;
