import { adminRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { readJsonRecordOrThrow } from "#lib/http.ts";
import { removeGuildFromBot } from "#lib/admin.ts";

export const POST = adminRoute<{ id: string }>(async (request, { id }) => {
  const body = await readJsonRecordOrThrow(request);
  return json(await removeGuildFromBot(id, body));
});
