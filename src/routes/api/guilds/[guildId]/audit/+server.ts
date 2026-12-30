import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { listGuildAudit } from "#lib/dashboard-audit.ts";

export const GET = guildRoute(async (request, { guildId }) => json(listGuildAudit(guildId, new URL(request.url).searchParams)));
