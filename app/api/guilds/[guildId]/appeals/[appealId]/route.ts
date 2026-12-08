import { NextResponse } from "next/server.js";
import { guildRoute, discordAccountOf, jsonError, readJson } from "#lib/guild-access.ts";
import { recordDashboardChange } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { appealStatusMeta } from "#lib/labels.ts";
import { guildLang } from "#lib/i18n/bot.ts";
import { applyAppealReversal, claimAppeal, getAppeal, notifyAppealStatus, reviewActions, reviewAppeal, reversalFor } from "#lib/appeals.ts";

export const POST = guildRoute<{ guildId: string; appealId: string }>(async (request, { guildId, user, params }) => {
  const appealId = Number(params.appealId);
  if (!Number.isInteger(appealId) || appealId <= 0) return jsonError("Некорректный номер апелляции.");
  const body = await readJson<{ action?: unknown; comment?: unknown }>(request);
  const rawAction = body?.action;
  const action = typeof rawAction === "string" ? reviewActions.find(candidate => candidate === rawAction) : undefined;
  if (!action) return jsonError("Некорректное действие.");
  const comment = typeof body?.comment === "string" ? body.comment.trim().slice(0, 500) || null : null;
  const discordAccount = discordAccountOf(user.id);
  const reviewerId = discordAccount?.accountId ?? user.id;

  const existing = getAppeal(guildId, appealId);
  if (!existing) return jsonError("Апелляция не найдена.", 404);
  if (existing.status !== "pending" && existing.status !== "reviewing") {
    return jsonError("Апелляция уже закрыта.", 409);
  }
  const previousStatus = existing.status;
  const reversal = action === "approved" ? reversalFor(existing.type) : null;
  let reversalResult = null;
  if (reversal) {
    const claimed = claimAppeal(guildId, appealId, reviewerId, comment);
    if (!claimed) return jsonError("Апелляция уже закрыта.", 409);
    reversalResult = await applyAppealReversal(guildLang(guildId), guildId, existing.user_id, reversal);
    if (!reversalResult.ok) {
      return jsonError("Не удалось снять наказание в Discord. Апелляция осталась на рассмотрении, попробуйте ещё раз.", 502);
    }
  }

  const result = reviewAppeal({ guildId, appealId, action, reviewerId, comment });
  if (!result.ok) return jsonError(result.error, result.status);
  const { appeal } = result.value;
  const finalAppeal = appeal;
  const notified = await notifyAppealStatus(finalAppeal, reversalResult);
  const statusLabel = (status: string) => appealStatusMeta[status]?.label ?? status;
  recordDashboardChange(guildId, user, AUDIT_SECTION.appeals, `Апелляция #${appeal.number}: «${statusLabel(previousStatus)}» → «${statusLabel(finalAppeal.status)}»${comment ? ` · комментарий: ${comment}` : ""}`);

  return NextResponse.json({ ok: true, appeal: finalAppeal, reversal: reversalResult ? { ...reversalResult, failed: !reversalResult.ok } : null, notified });
});
