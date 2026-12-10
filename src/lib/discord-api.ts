import { setTimeout as delay } from "node:timers/promises";
import { logger } from "./logger.ts";

type DiscordRole = { id: string; name?: string; managed: boolean; position: number };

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
  const response = await fetch(`https://discord.com/api/v10${path}`, { ...init, signal, headers: { ...(init?.headers as Record<string, string> ?? {}), Authorization: `Bot ${token}` }, cache: "no-store" });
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

export async function sendDiscordDM(userId: string, content: string): Promise<boolean> {
  if (!process.env.DISCORD_TOKEN) return false;
  try {
    const headers = { "content-type": "application/json" };
    const channel = await discordFetch("/users/@me/channels", { method: "POST", headers, body: JSON.stringify({ recipient_id: userId }) });
    if (!channel.ok) return false;
    const { id } = await channel.json() as { id: string };
    const message = await discordFetch(`/channels/${id}/messages`, { method: "POST", headers, body: JSON.stringify({ content: content.slice(0, 2000) }) });
    return message.ok;
  } catch { return false; }
}
