import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { listGuildAppeals } from "#lib/appeals.ts";

export const GET = guildRoute(async (request, { guildId }) => json(await listGuildAppeals(guildId, new URL(request.url))));
