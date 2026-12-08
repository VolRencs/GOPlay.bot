import { type SQLInputValue } from "node:sqlite";
import { withTransaction } from "../db/database.ts";
import { stmt } from "../db/statements.ts";
import { read, type ReadStatement } from "../db/typed.ts";
import { discordFetch, sendDiscordDM } from "./discord-api.ts";
import { punishmentLabel } from "./labels.ts";
import type { Locale } from "./i18n/core.ts";
import { guildLang } from "./i18n/bot.ts";
import { trAppeals } from "./i18n/bot/appeals.ts";

import { appealStatuses, type AppealSource, type AppealStatus } from "../contracts/appeals.ts";
import type { AppealPunishmentRow, AppealRow } from "../db/rows.ts";
export { appealStatuses };
export type { AppealStatus } from "../contracts/appeals.ts";
export const reviewActions = ["reviewing", "approved", "rejected", "closed"] as const;
type ReviewAction = (typeof reviewActions)[number];

export const appealPunishmentTypes = ["warn", "timeout", "ban"] as const;
export type AppealPunishmentType = (typeof appealPunishmentTypes)[number];

type Punishment = AppealPunishmentRow;
type Appeal = AppealRow;
type AppealView = AppealSource;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
type ReviewResultValue = { ok: true; value: ReviewResult } | { ok: false; error: string; status: number };

function getPunishment(punishmentId: number): Punishment | undefined {
  return stmt.appealPunishment.get(punishmentId);
}

function nextAppealNumber(guildId: string): number {
  const row = stmt.appealNextNumber.get(guildId);
  if (!row) throw new Error("Гильдия не найдена");
  return row.appeal_counter;
}

function existingError(lang: Locale, existing: { id: number; number: number; status: AppealStatus } | undefined) {
  if (!existing) return trAppeals(lang, "createFail");
  if (existing.status === "declined") return trAppeals(lang, "alreadyDeclined");
  return trAppeals(lang, "duplicateShort", { n: String(existing.number) });
}

function insertAppeal(guildId: string, userId: string, punishmentId: number, type: string, reason: string, status: AppealStatus): Appeal {
  const at = Date.now();
  return withTransaction(() => {
    const number = nextAppealNumber(guildId);
    const result = stmt.appealInsert.run(guildId, userId, punishmentId, type, reason, status, number, at, at);
    return stmt.appealById.get(Number(result.lastInsertRowid), guildId)!;
  });
}

export function createAppeal(input: { guildId: string; userId: string; punishmentId: number; reason: string; type?: AppealPunishmentType | undefined }): Result<Appeal> {
  const lang = guildLang(input.guildId);
  const punishment = getPunishment(input.punishmentId);
  if (!punishment || punishment.guild_id !== input.guildId) return { ok: false, error: trAppeals(lang, "notFound") };
  if (punishment.user_id !== input.userId) return { ok: false, error: trAppeals(lang, "notYours") };
  const reason = input.reason.trim();
  if (reason.length < 10) return { ok: false, error: trAppeals(lang, "reasonTooShort") };
  if (reason.length > 4000) return { ok: false, error: trAppeals(lang, "reasonTooLong") };
  const existing = stmt.appealExisting.get(input.punishmentId);
  if (existing) return { ok: false, error: existingError(lang, existing) };
  try {
    return { ok: true as const, value: insertAppeal(input.guildId, input.userId, input.punishmentId, input.type ?? punishment.type, reason, "pending") };
  } catch {
    const raced = stmt.appealExisting.get(input.punishmentId);
    return { ok: false, error: existingError(lang, raced) };
  }
}

export function declineAppeal(input: { guildId: string; userId: string; punishmentId: number }): Result<Appeal | null> {
  const lang = guildLang(input.guildId);
  const punishment = getPunishment(input.punishmentId);
  if (!punishment || punishment.guild_id !== input.guildId) return { ok: false, error: trAppeals(lang, "notFound") };
  if (punishment.user_id !== input.userId) return { ok: false, error: trAppeals(lang, "notYours") };
  const existing = stmt.appealExisting.get(input.punishmentId);
  if (existing) return existing.status === "declined" ? { ok: true, value: null } : { ok: false, error: existingError(lang, existing) };
  try {
    return { ok: true as const, value: insertAppeal(input.guildId, input.userId, input.punishmentId, punishment.type, trAppeals(lang, "declinedReason"), "declined") };
  } catch (error) {
    const raced = stmt.appealExisting.get(input.punishmentId);
    if (raced?.status === "declined") return { ok: true, value: null };
    if (raced) return { ok: false, error: existingError(lang, raced) };
    throw error;
  }
}

export function getAppeal(guildId: string, appealId: number): Appeal | undefined {
  return stmt.appealById.get(appealId, guildId);
}

/** Atomically moves a pending/reviewing appeal to "reviewing" before Discord side effects. */
export function claimAppeal(guildId: string, appealId: number, reviewerId: string, comment: string | null): Appeal | null {
  const at = Date.now();
  const result = stmt.appealUpdate.run("reviewing", comment, at, reviewerId, at, appealId, guildId);
  return result.changes === 0 ? null : stmt.appealById.get(appealId, guildId) ?? null;
}

type ReviewResult = { appeal: Appeal; reversal: "unban" | "untimeout" | null; previousStatus: AppealStatus };
export function reviewAppeal(input: { guildId: string; appealId: number; action: ReviewAction; reviewerId: string; comment?: string | null }): ReviewResultValue {
  const lang = guildLang(input.guildId);
  const appeal = stmt.appealById.get(input.appealId, input.guildId);
  if (!appeal) return { ok: false, error: trAppeals(lang, "appealNotFound"), status: 404 };
  if (appeal.status !== "pending" && appeal.status !== "reviewing") return { ok: false, error: trAppeals(lang, "appealClosedAlready"), status: 409 };
  if (input.action === "reviewing" && appeal.status === "reviewing") return { ok: false, error: trAppeals(lang, "alreadyReviewing"), status: 409 };
  const comment = typeof input.comment === "string" ? input.comment.trim().slice(0, 500) || null : null;
  const at = Date.now();
  const result = stmt.appealUpdate.run(input.action, comment, at, input.reviewerId, at, input.appealId, input.guildId);
  if (result.changes === 0) return { ok: false, error: trAppeals(lang, "appealClosedAlready"), status: 409 };
  const reversal = input.action === "approved" ? reversalFor(appeal.type) : null;
  return { ok: true, value: { appeal: { ...appeal, status: input.action, moderator_comment: comment, updated_at: at, reviewed_by: input.reviewerId, reviewed_at: at }, reversal, previousStatus: appeal.status } };
}

export function reversalFor(type: string): "unban" | "untimeout" | null {
  if (type === "ban") return "unban";
  if (type === "timeout") return "untimeout";
  return null;
}

/** Keep an approved appeal retryable when Discord rejected the reversal. */
export function reopenAppeal(guildId: string, appealId: number, reviewerId: string): boolean {
  const at = Date.now();
  return stmt.appealReopen.run(at, reviewerId, at, appealId, guildId).changes === 1;
}

export async function applyAppealReversal(lang: Locale, guildId: string, userId: string, reversal: "unban" | "untimeout"): Promise<{ ok: boolean; label: string }> {
  const label = punishmentLabel(lang, reversal === "unban" ? "ban" : "timeout");
  if (!process.env.DISCORD_TOKEN) return { ok: false, label };
  try {
    const response = reversal === "unban"
      ? await discordFetch(`/guilds/${guildId}/bans/${userId}`, { method: "DELETE" })
      : await discordFetch(`/guilds/${guildId}/members/${userId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ communication_disabled_until: null }) });
    return { ok: response.ok || (reversal === "unban" && response.status === 404), label };
  } catch { return { ok: false, label }; }
}

export async function notifyAppealStatus(appeal: Appeal, reversal?: { ok: boolean; label: string } | null): Promise<boolean> {
  const lang = guildLang(appeal.guild_id);
  const guildRow = stmt.guildName.get(appeal.guild_id);
  const server = guildRow?.name ?? trAppeals(lang, "serverFallback");
  const typeLabel = punishmentLabel(lang, appeal.type);
  const reason = appeal.reason.trim().slice(0, 500);
  const comment = appeal.moderator_comment ? trAppeals(lang, "dmComment", { c: appeal.moderator_comment }) : "";
  let content: string;
  if (appeal.status === "reviewing") content = trAppeals(lang, "dmReviewing", { n: String(appeal.number), server });
  else if (appeal.status === "approved") {
    const outcome = reversal
      ? (reversal.ok ? trAppeals(lang, "dmOutcomeReverted", { label: reversal.label }) : trAppeals(lang, "dmOutcomeFailed", { label: reversal.label }))
      : trAppeals(lang, "dmOutcomeCancelled");
    content = trAppeals(lang, "dmApproved", { n: String(appeal.number), server, type: typeLabel, outcome, reason, comment });
  } else if (appeal.status === "rejected") content = trAppeals(lang, "dmRejected", { n: String(appeal.number), server, type: typeLabel, reason, comment });
  else if (appeal.status === "closed") content = trAppeals(lang, "dmClosed", { n: String(appeal.number), server });
  else return false;
  return sendDiscordDM(appeal.user_id, content);
}

export type AppealListQuery = { guildId: string; status?: AppealStatus | "all"; userId?: string; moderatorId?: string; from?: number; to?: number; limit?: number; offset?: number };
const listAppealCache = new Map<string, ReadStatement<AppealView>>();

export function listAppeals(query: AppealListQuery): AppealView[] {
  const clauses = ["a.guild_id=?"];
  const params: SQLInputValue[] = [query.guildId];
  if (query.status && query.status !== "all") { clauses.push("a.status=?"); params.push(query.status); }
  if (query.userId) { clauses.push("a.user_id=?"); params.push(query.userId); }
  if (query.moderatorId) { clauses.push("a.reviewed_by=?"); params.push(query.moderatorId); }
  if (query.from !== undefined) { clauses.push("a.created_at>=?"); params.push(query.from); }
  if (query.to !== undefined) { clauses.push("a.created_at<=?"); params.push(query.to); }
  params.push(Math.max(1, Math.min(200, query.limit ?? 100)), Math.max(0, query.offset ?? 0));
  const key = clauses.join("|");
  let queryStmt = listAppealCache.get(key);
  if (!queryStmt) {
    if (listAppealCache.size >= 32) listAppealCache.clear();
    queryStmt = read<AppealView>(`SELECT a.*,m.reason AS punishment_reason,m.created_at AS punishment_created_at FROM appeals a JOIN moderation_actions m ON m.id=a.punishment_id WHERE ${clauses.join(" AND ")} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`);
    listAppealCache.set(key, queryStmt);
  }
  return queryStmt.all(...params);
}
