import { guildRoute, requireBotToken } from "#lib/guild-access.ts";
import { json, jsonError } from "#lib/json.ts";
import { readJson } from "#lib/http.ts";
import { createKeyedLock } from "#lib/cache.ts";
import { recordDashboardChange } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { appealStatusMeta } from "#lib/labels.ts";
import { guildLang } from "#lib/i18n/bot.ts";
import { applyAppealReversal, claimAppeal, getAppeal, notifyAppealStatus, reviewAppeal, reversalFor } from "#lib/appeals.ts";
import { parseAppealReviewInput, type AppealReviewDto } from "#contracts/appeals.ts";

const appealLocks = createKeyedLock();

export const POST = guildRoute<{ guildId: string; appealId: string }>(async (request, { guildId, user, discordAccount, params }) => {
  const appealId = Number(params.appealId);
  if (!Number.isInteger(appealId) || appealId <= 0) return jsonError("Некорректный номер апелляции.");
  const parsed = parseAppealReviewInput(await readJson<{ action?: unknown; comment?: unknown }>(request));
  if (!parsed.ok) return jsonError(parsed.error);
  const { action, comment } = parsed.value;
  const reviewerId = discordAccount.accountId;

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
      const tokenError = requireBotToken();
      if (tokenError) return tokenError;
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
    const notified = await notifyAppealStatus(appeal, reversalResult);
    const statusLabel = (status: string) => appealStatusMeta[status]?.label.ru ?? status;
    recordDashboardChange(guildId, user, AUDIT_SECTION.appeals, `Апелляция #${appeal.number}: «${statusLabel(previousStatus)}» → «${statusLabel(appeal.status)}»${comment ? ` · комментарий: ${comment}` : ""}`);
    const responseAppeal: AppealReviewDto = { id: appeal.id, number: appeal.number, status: appeal.status, moderatorComment: appeal.moderator_comment, reviewedBy: appeal.reviewed_by, reviewedAt: appeal.reviewed_at, updatedAt: appeal.updated_at };

    return json({ ok: true, appeal: responseAppeal, reversal: reversalResult ? { ...reversalResult, failed: !reversalResult.ok } : null, notified });
  });
});
