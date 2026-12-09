import { NextResponse } from "next/server.js";
import { guildRoute, discordAccountOf, jsonError, readJson } from "#lib/guild-access.ts";
import { createKeyedLock } from "#lib/cache.ts";
import { recordDashboardChange } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { appealStatusMeta } from "#lib/labels.ts";
import { guildLang } from "#lib/i18n/bot.ts";
import { applyAppealReversal, claimAppeal, getAppeal, notifyAppealStatus, reviewAppeal, reversalFor } from "#lib/appeals.ts";
import { parseAppealReviewInput, type AppealReviewDto } from "#contracts/appeals.ts";

const appealLocks = createKeyedLock();

export const POST = guildRoute<{ guildId: string; appealId: string }>(async (request, { guildId, user, params }) => {
  const appealId = Number(params.appealId);
  if (!Number.isInteger(appealId) || appealId <= 0) return jsonError("Некорректный номер апелляции.");
  const parsed = parseAppealReviewInput(await readJson<{ action?: unknown; comment?: unknown }>(request));
  if (!parsed.ok) return parsed.response;
  const { action, comment } = parsed.value;
  const discordAccount = discordAccountOf(user.id);
  const reviewerId = discordAccount?.accountId ?? user.id;

  return appealLocks(`${guildId}:${appealId}`, async () => {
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
    const statusLabel = (status: string) => appealStatusMeta[status]?.label.ru ?? status;
    recordDashboardChange(guildId, user, AUDIT_SECTION.appeals, `Апелляция #${appeal.number}: «${statusLabel(previousStatus)}» → «${statusLabel(finalAppeal.status)}»${comment ? ` · комментарий: ${comment}` : ""}`);
    const responseAppeal: AppealReviewDto = { id: finalAppeal.id, number: finalAppeal.number, status: finalAppeal.status, moderatorComment: finalAppeal.moderator_comment, reviewedBy: finalAppeal.reviewed_by, reviewedAt: finalAppeal.reviewed_at, updatedAt: finalAppeal.updated_at };

    return NextResponse.json({ ok: true, appeal: responseAppeal, reversal: reversalResult ? { ...reversalResult, failed: !reversalResult.ok } : null, notified });
  });
});
