import { NextResponse } from "next/server.js";
import { guildRoute } from "#lib/guild-access.ts";
import { parsePagination } from "#lib/format.ts";
import { auditQueries } from "#db/statements.ts";
import { toAuditDto, type AuditListDto } from "#contracts/dashboard.ts";

export const GET = guildRoute(async (request, { guildId }) => {
  const url = new URL(request.url);
  const { limit, offset } = parsePagination(url.searchParams);
  const section = url.searchParams.get("section")?.trim().slice(0, 50) || null;

  const rows = section ? auditQueries.bySection.all(guildId, section, limit, offset) : auditQueries.list.all(guildId, limit, offset);
  const total = (section ? auditQueries.countBySection.get(guildId, section) : auditQueries.count.get(guildId))?.total ?? 0;
  return NextResponse.json<AuditListDto>({ entries: rows.map(toAuditDto), total });
});
