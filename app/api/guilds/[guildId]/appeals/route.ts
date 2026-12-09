import { NextResponse } from "next/server.js";
import { guildRoute } from "#lib/guild-access.ts";
import { listAppeals } from "#lib/appeals.ts";
import { parseAppealListQuery, toDto as toAppealDto, type AppealsListDto } from "#contracts/appeals.ts";

export const GET = guildRoute(async (request, { guildId }) => {
  const parsed = parseAppealListQuery(new URL(request.url), guildId);
  if (!parsed.ok) return parsed.response;
  const appeals = listAppeals(parsed.value);
  return NextResponse.json<AppealsListDto>({ appeals: appeals.map(toAppealDto) });
});
