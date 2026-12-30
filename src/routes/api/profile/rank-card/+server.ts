import { guardMutation, routeHandler } from "#lib/api-route.ts";
import { isAllowedAccount, resolveSession } from "#lib/guild-access.ts";
import { readJsonRecordOrThrow } from "#lib/http.ts";
import { ApiError, json, jsonError } from "#lib/json.ts";
import { setRankCardPreference } from "#lib/user-preferences.ts";

export const POST = routeHandler<{ accountId: string }>({
  resolve: async event => {
    const gate = guardMutation(event.request);
    if (gate) return gate;
    const resolved = await resolveSession(event.request.headers);
    if (!resolved) return jsonError("Требуется авторизация.", 401);
    const account = resolved.discordAccount;
    if (!account || !isAllowedAccount(account)) return jsonError("У этого аккаунта нет доступа к панели.", 403);
    return { accountId: account.accountId };
  },
  handler: async (request, { accountId }) => {
    const body = await readJsonRecordOrThrow(request);
    const card = body.card;
    if (typeof card !== "string" || !setRankCardPreference(accountId, card)) {
      throw new ApiError(400, "Этот стиль карточки ещё не открыт.");
    }
    return json({ ok: true, card });
  },
  errorLog: "[API] Не удалось сохранить стиль карточки",
});
