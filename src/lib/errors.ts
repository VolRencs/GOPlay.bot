import { logger } from "./logger.ts";
import type { Interaction, RepliableInteraction } from "discord.js";

const EPHEMERAL_FLAG = 1 << 6; // discord.js MessageFlags.Ephemeral (kept local so web routes don't import discord.js)

export function guard(scope: string, fn: () => unknown): void {
  void Promise.try(fn).catch((error: unknown) => logger.error(`[${scope}]`, error));
}

type DiscordErrorLike = { code?: unknown; status?: unknown; message?: unknown; rawError?: { code?: unknown; message?: unknown } };

function errorObject(error: unknown): DiscordErrorLike | null {
  if (!error || typeof error !== "object") return null;
  return error as DiscordErrorLike;
}

function discordErrorCodes(error: unknown): number[] {
  const e = errorObject(error);
  if (!e) return [];
  return [e.code, e.rawError?.code].map(value => Number(value)).filter(Number.isFinite);
}

export function discordErrorText(error: unknown, options: { includeNumbers?: boolean } = {}): string {
  const e = errorObject(error);
  if (!e) return String(error);
  return [e.code, e.message, e.rawError?.code, e.rawError?.message]
    .filter((part): part is string | number => typeof part === "string" || (options.includeNumbers === true && typeof part === "number"))
    .map(String)
    .join(" ");
}

function replyInteractionError(i: RepliableInteraction, content: string): void {
  if (i.replied) return;
  void (i.deferred ? i.editReply(content) : i.reply({ content, flags: EPHEMERAL_FLAG })).catch(() => null);
}

/** Ephemeral reply that ignores expired interactions and Discord errors. */
export async function replyEphemeral(i: RepliableInteraction, content: string): Promise<void> {
  await i.reply({ content, flags: EPHEMERAL_FLAG }).catch(() => null);
}

/** Parses a colon-separated customId with a fixed prefix (including its colon). */
export function parseCustomId(customId: string, prefix: string): string[] | null {
  return customId.startsWith(prefix) ? customId.slice(prefix.length).split(":") : null;
}


export function failInteraction(message: string, i: Interaction, error: unknown, content: string, ...context: unknown[]): void {
  logger.warn(message, ...context, error);
  if (i.isRepliable()) replyInteractionError(i, content);
}

export function hasDiscordError(error: unknown, match: { status?: number | readonly number[]; codes?: readonly number[]; mode?: "and" | "or" }): boolean {
  const e = errorObject(error);
  if (!e) return false;
  const statuses = match.status === undefined ? null : Array.isArray(match.status) ? match.status : [match.status];
  const status = Number(e.status);
  const codes = discordErrorCodes(error);
  const statusMatch = statuses ? statuses.includes(status) : false;
  const codeMatch = match.codes ? match.codes.some(code => codes.includes(code)) : false;
  if (statuses && match.codes) return match.mode === "and" ? statusMatch && codeMatch : statusMatch || codeMatch;
  return statuses ? statusMatch : codeMatch;
}

export function isMissingDiscordResource(error: unknown, kind: "message" | "channel" | "member" | "any" = "any"): boolean {
  const e = errorObject(error);
  if (!e) return false;
  if (e.status === 404) return true;
  const codes = discordErrorCodes(error);
  if (kind === "message") return codes.includes(10008);
  if (kind === "channel") return codes.includes(10003);
  if (kind === "member") return codes.includes(10007);
  return codes.includes(10003) || codes.includes(10007) || codes.includes(10008);
}

// SvelteKit/adapter-node has no dedicated `after` hook; fire-and-forget work keeps running
// after the response is sent because the process stays alive.
export function after(task: () => unknown): void {
  void Promise.try(task)
    .catch(error => logger.error("[AFTER] Фоновая задача завершилась с ошибкой", error));
}
