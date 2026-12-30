import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { getGuildStats } from "#lib/guild-stats.ts";

export const GET = guildRoute(async (request, { guildId }) => json(await getGuildStats(guildId, new URL(request.url).searchParams.get("period"))));
