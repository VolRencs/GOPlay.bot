import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { readJsonOrThrow } from "#lib/http.ts";
import { ApiError } from "#lib/json.ts";
import { reviewGuildAppeal } from "#lib/appeals.ts";

export const POST = guildRoute<{ guildId: string; appealId: string }>(async (request, { guildId, user, discordAccount, params }) => {
  const appealId = Number(params.appealId);
  if (!Number.isInteger(appealId) || appealId <= 0) throw new ApiError(400, "Некорректный номер апелляции.");
  const body = await readJsonOrThrow<unknown>(request, "Некорректное действие.");
  return json(await reviewGuildAppeal(guildId, { id: user.id, name: user.name }, discordAccount.accountId, appealId, body));
});
