import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { readJsonRecordOrThrow } from "#lib/http.ts";
import { automodSnapshot, updateAutomod } from "#lib/automod/service.ts";

export const GET = guildRoute((_, { guildId }) => json(automodSnapshot(guildId)));

export const PUT = guildRoute(async (request, { guildId, user }) => {
  const body = await readJsonRecordOrThrow(request);
  return json(await updateAutomod(guildId, user, body));
});
