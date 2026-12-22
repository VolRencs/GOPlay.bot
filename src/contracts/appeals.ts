import { parsePagination } from "../lib/format.ts";
import { isSnowflake } from "../lib/ids.ts";
import type { ParseResult } from "../lib/json.ts";

const appealStatuses = ["pending", "reviewing", "approved", "rejected", "closed", "declined"] as const;
export type AppealStatus = (typeof appealStatuses)[number];
const reviewActions = ["reviewing", "approved", "rejected", "closed"] as const;
export type ReviewAction = (typeof reviewActions)[number];
export type AppealListQuery = { guildId: string; status?: AppealStatus | "all"; userId?: string; moderatorId?: string; from?: number; to?: number; limit?: number; offset?: number };

export function parseAppealReviewInput(body: { action?: unknown; comment?: unknown } | null): ParseResult<{ action: ReviewAction; comment: string | null }> {
  const action = typeof body?.action === "string" ? reviewActions.find(candidate => candidate === body.action) : undefined;
  if (!action) return { ok: false, error: "Некорректное действие." };
  const comment = typeof body?.comment === "string" ? body.comment.trim().slice(0, 500) || null : null;
  return { ok: true, value: { action, comment } };
}

export function parseAppealListQuery(url: URL, guildId: string): ParseResult<AppealListQuery> {
  const rawStatus = url.searchParams.get("status") ?? "all";
  if (rawStatus !== "all" && !appealStatuses.some(value => value === rawStatus)) return { ok: false, error: "Некорректный статус апелляции." };
  const status: AppealStatus | "all" = rawStatus === "all" ? "all" : appealStatuses.find(value => value === rawStatus)!;
  const userId = url.searchParams.get("userId")?.trim() || undefined;
  const moderatorId = url.searchParams.get("moderatorId")?.trim() || undefined;
  if ((userId !== undefined && !isSnowflake(userId)) || (moderatorId !== undefined && !isSnowflake(moderatorId)))
    return { ok: false, error: "Некорректный ID пользователя." };
  const fromRaw = url.searchParams.get("from");
  const toRaw = url.searchParams.get("to");
  const from = fromRaw === null || fromRaw === "" ? undefined : Number(fromRaw);
  const to = toRaw === null || toRaw === "" ? undefined : Number(toRaw);
  if ((from !== undefined && !Number.isFinite(from)) || (to !== undefined && !Number.isFinite(to)))
    return { ok: false, error: "Некорректный диапазон дат." };
  const { limit, offset } = parsePagination(url.searchParams, { defaultLimit: 100 });
  const query: AppealListQuery = { guildId, status, limit, offset };
  if (userId !== undefined) query.userId = userId;
  if (moderatorId !== undefined) query.moderatorId = moderatorId;
  if (from !== undefined) query.from = from;
  if (to !== undefined) query.to = to;
  return { ok: true, value: query };
}

export type AppealDto = {
  id: number;
  number: number;
  guildId: string;
  userId: string;
  userName: string | null;
  punishmentId: number;
  type: string;
  reason: string;
  moderatorComment: string | null;
  status: AppealStatus;
  createdAt: number;
  updatedAt: number;
  reviewedBy: string | null;
  reviewerName: string | null;
  reviewedAt: number | null;
  punishmentReason: string | null;
  punishmentCreatedAt: number;
};

export type AppealsListDto = { appeals: AppealDto[] };
export type AppealReviewDto = Pick<AppealDto, "id" | "number" | "status" | "moderatorComment" | "reviewedBy" | "reviewedAt" | "updatedAt">;

export type AppealFields = {
  id: number;
  number: number;
  guild_id: string;
  user_id: string;
  punishment_id: number;
  type: string;
  reason: string;
  moderator_comment: string | null;
  status: AppealStatus;
  created_at: number;
  updated_at: number;
  reviewed_by: string | null;
  reviewed_at: number | null;
};

export type AppealSource = AppealFields & {
  punishment_reason: string | null;
  punishment_created_at: number;
};

export function toDto(row: AppealSource, names?: ReadonlyMap<string, string>): AppealDto {
  return {
    id: row.id,
    number: row.number,
    guildId: row.guild_id,
    userId: row.user_id,
    userName: names?.get(row.user_id) ?? null,
    punishmentId: row.punishment_id,
    type: row.type,
    reason: row.reason,
    moderatorComment: row.moderator_comment,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reviewedBy: row.reviewed_by,
    reviewerName: row.reviewed_by ? names?.get(row.reviewed_by) ?? null : null,
    reviewedAt: row.reviewed_at,
    punishmentReason: row.punishment_reason,
    punishmentCreatedAt: row.punishment_created_at,
  };
}
