import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { readJsonRecordOrThrow } from "#lib/http.ts";
import { runGuildCleanup } from "#lib/server-cleanup.ts";

export const POST = guildRoute(async (request, { guildId, user }) => {
  const body = await readJsonRecordOrThrow(request);
  return json(await runGuildCleanup(guildId, user, body.target));
});
