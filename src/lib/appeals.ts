import { type SQLInputValue } from "node:sqlite";
import { read, withTransaction, type ReadStatement } from "../db/database.ts";
import { dmAllowed, stmt } from "../db/statements.ts";
import { discordFetch, sendDiscordDM } from "./discord-api.ts";
import { AUDIT_SECTION, appealStatusMeta, punishmentLabel } from "./labels.ts";
import { withKeyLock } from "./cache.ts";
import { logger } from "./logger.ts";
import type { Locale } from "./i18n.ts";
import { guildLang, trAppeals } from "./i18n.ts";
import { ApiError, type ParseResult } from "./json.ts";
import { parseAppealListQuery, parseAppealReviewInput, toDto as toAppealDto, type AppealReviewDto, type AppealsListDto } from "../contracts/appeals.ts";
import { assertBotToken } from "./discord-api.ts";
import { guildMemberNamesFor } from "./discord-members.ts";
import { recordDashboardChange } from "./dashboard-audit.ts";
import { recordAchievementMetric } from "./achievements/service.ts";

import type { AppealListQuery, AppealSource, AppealStatus, ReviewAction } from "../contracts/appeals.ts";
import type { AppealPunishmentRow, AppealRow } from "../db/statements.ts";

export const appealPunishmentTypes = ["warn", "timeout", "ban"] as const;
export type AppealPunishmentType = (typeof appealPunishmentTypes)[number];

type Punishment = AppealPunishmentRow;
type Appeal = AppealRow;
type AppealView = AppealSource;

type ReviewResultValue = { ok: true; value: ReviewResult } | { ok: false; error: string; status: number };

function getPunishment(punishmentId: number): Punishment | undefined {
  return stmt.appealPunishment.get(punishmentId);
}

function getOwnedPunishment(lang: Locale, guildId: string, userId: string, punishmentId: number): ParseResult<Punishment> {
  const punishment = getPunishment(punishmentId);
  if (!punishment || punishment.guild_id !== guildId) return { ok: false, error: trAppeals(lang, "notFound") };
  if (punishment.user_id !== userId) return { ok: false, error: trAppeals(lang, "notYours") };
  return { ok: true, value: punishment };
}

function nextAppealNumber(guildId: string): number {
  const row = stmt.appealNextNumber.get(guildId);
  if (!row) throw new Error("Гильдия не найдена");
  return row.appeal_counter;
}

function existingError(lang: Locale, existing: { number: number; status: AppealStatus } | undefined) {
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

export function createAppeal(input: { guildId: string; userId: string; punishmentId: number; reason: string; type?: AppealPunishmentType | undefined }): ParseResult<Appeal> {
  const lang = guildLang(input.guildId);
  const owned = getOwnedPunishment(lang, input.guildId, input.userId, input.punishmentId);
  if (!owned.ok) return owned;
  const punishment = owned.value;
  const reason = input.reason.trim();
  if (reason.length < 10) return { ok: false, error: trAppeals(lang, "reasonTooShort") };
  if (reason.length > 4000) return { ok: false, error: trAppeals(lang, "reasonTooLong") };
  const existing = stmt.appealExisting.get(input.punishmentId);
  if (existing) return { ok: false, error: existingError(lang, existing) };
  let appealType = punishment.type;
  if (input.type !== undefined) {
    const validType = appealPunishmentTypes.find(type => type === input.type);
    if (!validType || (punishment.type !== "automod" && punishment.type !== validType)) {
      return { ok: false, error: trAppeals(lang, "createFail") };
    }
    appealType = validType;
  }
  try {
    return { ok: true as const, value: insertAppeal(input.guildId, input.userId, input.punishmentId, appealType, reason, "pending") };
  } catch (error) {
    const raced = stmt.appealExisting.get(input.punishmentId);
    if (!raced) throw error;
    return { ok: false, error: existingError(lang, raced) };
  }
}

export function declineAppeal(input: { guildId: string; userId: string; punishmentId: number }): ParseResult<Appeal | null> {
  const lang = guildLang(input.guildId);
  const owned = getOwnedPunishment(lang, input.guildId, input.userId, input.punishmentId);
  if (!owned.ok) return owned;
  const punishment = owned.value;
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

function getAppeal(guildId: string, appealId: number): Appeal | undefined {
  return stmt.appealById.get(appealId, guildId);
}

/** Atomically moves a pending/reviewing appeal to "reviewing" before Discord side effects. */
export function claimAppeal(guildId: string, appealId: number, reviewerId: string, comment: string | null): Appeal | null {
  const appeal = stmt.appealById.get(appealId, guildId);
  if (!appeal) return null;
  if (appeal.status === "reviewing" && appeal.reviewed_by && appeal.reviewed_by !== reviewerId) return null;
  if (appeal.status !== "pending" && appeal.status !== "reviewing") return null;
  const at = Date.now();
  const result = stmt.appealUpdate.run("reviewing", comment, at, reviewerId, at, appealId, guildId, appeal.status);
  return result.changes === 0 ? null : stmt.appealById.get(appealId, guildId) ?? null;
}

type ReviewResult = { appeal: Appeal; reversal: "unban" | "untimeout" | null };
export function reviewAppeal(input: { guildId: string; appealId: number; action: ReviewAction; reviewerId: string; comment?: string | null }): ReviewResultValue {
  const lang = guildLang(input.guildId);
  const appeal = stmt.appealById.get(input.appealId, input.guildId);
  if (!appeal) return { ok: false, error: trAppeals(lang, "appealNotFound"), status: 404 };
  if (appeal.status !== "pending" && appeal.status !== "reviewing") return { ok: false, error: trAppeals(lang, "appealClosedAlready"), status: 409 };
  if (appeal.status === "reviewing" && appeal.reviewed_by && appeal.reviewed_by !== input.reviewerId && input.action !== "reviewing") {
    return { ok: false, error: trAppeals(lang, "alreadyReviewing"), status: 409 };
  }
  if (input.action === "reviewing" && appeal.status === "reviewing") return { ok: false, error: trAppeals(lang, "alreadyReviewing"), status: 409 };
  const comment = typeof input.comment === "string" ? input.comment.trim().slice(0, 500) || null : null;
  const at = Date.now();
  const result = stmt.appealUpdate.run(input.action, comment, at, input.reviewerId, at, input.appealId, input.guildId, appeal.status);
  if (result.changes === 0) return { ok: false, error: trAppeals(lang, "appealClosedAlready"), status: 409 };
  const reversal = input.action === "approved" ? reversalFor(appeal.type) : null;
  if (input.action === "approved") {
    try { recordAchievementMetric(input.guildId, appeal.user_id, "appeals_approved", 1); }
    catch (error) { logger.warn("[ACHIEVEMENTS] Не удалось учесть одобренную апелляцию", input.guildId, appeal.user_id, error); }
  }
  return { ok: true, value: { appeal: { ...appeal, status: input.action, moderator_comment: comment, updated_at: at, reviewed_by: input.reviewerId, reviewed_at: at }, reversal } };
}

export function reversalFor(type: string): "unban" | "untimeout" | null {
  if (type === "ban") return "unban";
  if (type === "timeout") return "untimeout";
  return null;
}

export async function applyAppealReversal(lang: Locale, guildId: string, userId: string, reversal: "unban" | "untimeout"): Promise<{ ok: boolean; label: string }> {
  const label = punishmentLabel(lang, reversal === "unban" ? "ban" : "timeout");
  try {
    const response = reversal === "unban"
      ? await discordFetch(`/guilds/${guildId}/bans/${userId}`, { method: "DELETE" })
      : await discordFetch(`/guilds/${guildId}/members/${userId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ communication_disabled_until: null }) });
    return { ok: response.ok || response.status === 404, label };
  } catch (error) {
    logger.warn("[APPEALS] Не удалось снять наказание в Discord", guildId, userId, reversal, error);
    return { ok: false, label };
  }
}

export async function notifyAppealStatus(appeal: Appeal, reversal?: { ok: boolean; label: string } | null): Promise<boolean> {
  if (!dmAllowed(appeal.user_id, "dm_appeals")) return false;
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

/** Reviews a guild appeal under a per-appeal lock, applying Discord reversal before status change. */
export async function reviewGuildAppeal(
  guildId: string,
  actor: { id: string; name: string },
  reviewerId: string,
  appealId: number,
  rawBody: unknown,
): Promise<{ ok: true; appeal: AppealReviewDto; reversal: { label: string } | null; notified: boolean }> {
  const parsed = parseAppealReviewInput(rawBody as { action?: unknown; comment?: unknown } | null);
  if (!parsed.ok) throw new ApiError(400, parsed.error);
  const { action, comment } = parsed.value;
  return withKeyLock(`${guildId}:appeal:${appealId}`, async () => {
    const existing = getAppeal(guildId, appealId);
    if (!existing) throw new ApiError(404, "Апелляция не найдена.");
    if (existing.status !== "pending" && existing.status !== "reviewing") throw new ApiError(409, "Апелляция уже закрыта.");
    const previousStatus = existing.status;
    const reversal = action === "approved" ? reversalFor(existing.type) : null;
    let reversalResult: { ok: boolean; label: string } | null = null;
    if (reversal) {
      assertBotToken();
      const claimed = claimAppeal(guildId, appealId, reviewerId, comment);
      if (!claimed) throw new ApiError(409, "Апелляция уже закрыта.");
      reversalResult = await applyAppealReversal(guildLang(guildId), guildId, existing.user_id, reversal);
      if (!reversalResult.ok) {
        stmt.appealUpdate.run(existing.status, existing.moderator_comment, existing.updated_at, existing.reviewed_by, existing.reviewed_at, appealId, guildId, "reviewing");
        throw new ApiError(502, "Не удалось снять наказание в Discord. Апелляция осталась на рассмотрении, попробуйте ещё раз.");
      }
    }

    const result = reviewAppeal({ guildId, appealId, action, reviewerId, comment });
    if (!result.ok) throw new ApiError(result.status, result.error);
    const { appeal } = result.value;
    const notified = await notifyAppealStatus(appeal, reversalResult);
    const statusLabel = (status: string) => appealStatusMeta[status]?.label.ru ?? status;
    recordDashboardChange(guildId, actor, AUDIT_SECTION.appeals, `Апелляция #${appeal.number}: «${statusLabel(previousStatus)}» → «${statusLabel(appeal.status)}»${comment ? ` · комментарий: ${comment}` : ""}`);
    const responseAppeal: AppealReviewDto = { id: appeal.id, number: appeal.number, status: appeal.status };
    return { ok: true, appeal: responseAppeal, reversal: reversalResult ? { label: reversalResult.label } : null, notified };
  });
}

/** Lists guild appeals with member names resolved for the dashboard. */
export async function listGuildAppeals(guildId: string, url: URL): Promise<AppealsListDto> {
  const parsed = parseAppealListQuery(url, guildId);
  if (!parsed.ok) throw new ApiError(400, parsed.error);
  const appeals = listAppeals(parsed.value);
  const ids = appeals.flatMap(appeal => appeal.reviewed_by ? [appeal.user_id, appeal.reviewed_by] : [appeal.user_id]);
  const names = await guildMemberNamesFor(guildId, ids);
  return { appeals: appeals.map(appeal => toAppealDto(appeal, names)) };
}
