import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { getGuildResourcesView } from "#lib/guild-resources.ts";

export const GET = guildRoute(async (_, { guildId }) => json(await getGuildResourcesView(guildId)));
