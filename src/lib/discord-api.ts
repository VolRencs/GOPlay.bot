import { setTimeout as delay } from "node:timers/promises";
import { logger } from "./logger.ts";
import { ttlCacheAsync } from "./cache.ts";
import { ApiError } from "./json.ts";
import { BOT_TOKEN_ERROR } from "./constants.ts";

type DiscordRole = { id: string; managed: boolean; position: number };

export function assignableRoles<T extends DiscordRole>(roles: readonly T[], botRoleIds: ReadonlySet<string>): T[] {
  const highest = roles.reduce((position, role) => botRoleIds.has(role.id) ? Math.max(position, role.position) : position, 0);
  return roles.filter(role => !role.managed && role.position < highest);
}

export class DiscordRateLimitError extends Error {
  readonly retryAfterMs: number;
  constructor(retryAfterMs: number) { super("Discord rate limit reached"); this.retryAfterMs = retryAfterMs; }
}

export async function withRateLimitRetry<T>(response: Response, retry: boolean, parse: (settled: Response) => Promise<T>, redo: () => Promise<T>): Promise<T> {
  if (response.status !== 429) return parse(response);
  const body = await response.clone().json().catch(() => null) as { retry_after?: unknown } | null;
  const raw = Number(body?.retry_after ?? response.headers.get("retry-after") ?? 1);
  const retryAfterMs = Math.max(250, Math.min(60_000, (Number.isFinite(raw) ? raw : 1) * 1000));
  if (retry && retryAfterMs <= 3_000) { await delay(retryAfterMs); return redo(); }
  throw new DiscordRateLimitError(retryAfterMs);
}

export async function discordFetch(path: string, init?: RequestInit, retry = true): Promise<Response> {
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN missing");
  const timeout = AbortSignal.timeout(15_000);
  const signal = init?.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bot ${token}`);
  const response = await fetch(`https://discord.com/api/v10${path}`, { ...init, signal, headers, cache: "no-store" });
  return withRateLimitRetry(response, retry, (settled) => Promise.resolve(settled), () => discordFetch(path, init, false));
}

export async function deleteDiscordMessage(channelId: string, messageId: string): Promise<boolean> {
  try {
    const response = await discordFetch(`/channels/${channelId}/messages/${messageId}`, { method: "DELETE" });
    if (!response.ok && response.status !== 404) logger.warn("[DISCORD] Не удалось удалить сообщение", channelId, messageId, response.status);
    return response.ok || response.status === 404;
  } catch (error) {
    logger.warn("[DISCORD] Ошибка удаления сообщения", channelId, messageId, error);
    return false;
  }
}

const dmChannels = ttlCacheAsync<string, string>(async (userId) => {
  const response = await discordFetch("/users/@me/channels", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ recipient_id: userId }),
  });
  if (!response.ok) throw new Error(`DM channel ${response.status}`);
  const { id } = await response.json() as { id: string };
  return id;
}, 300_000);

export type DiscordDmResult = "sent" | "permanent" | "retry";

export async function deliverDiscordDM(userId: string, content: string): Promise<DiscordDmResult> {
  if (!process.env.DISCORD_TOKEN) return "retry";
  try {
    const headers = { "content-type": "application/json" };
    const channelId = await dmChannels.get(userId);
    const message = await discordFetch(`/channels/${channelId}/messages`, { method: "POST", headers, body: JSON.stringify({ content: content.slice(0, 2000) }) });
    if (message.ok) return "sent";
    if (message.status === 404) { dmChannels.delete(userId); return "retry"; }
    return message.status === 403 ? "permanent" : "retry";
  } catch (error) {
    return error instanceof Error && error.message === "DM channel 403" ? "permanent" : "retry";
  }
}

export async function sendDiscordDM(userId: string, content: string): Promise<boolean> {
  return (await deliverDiscordDM(userId, content)) === "sent";
}

export const hasBotToken = (): boolean => Boolean(process.env.DISCORD_TOKEN);

export function assertBotToken(): void {
  if (!hasBotToken()) throw new ApiError(503, BOT_TOKEN_ERROR);
}
