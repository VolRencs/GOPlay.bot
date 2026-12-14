import { NextResponse } from "next/server.js";
import { guildMemberNamesFor, guildRoute } from "#lib/guild-access.ts";
import { jsonError } from "#lib/json.ts";
import { listAppeals } from "#lib/appeals.ts";
import { parseAppealListQuery, toDto as toAppealDto, type AppealsListDto } from "#contracts/appeals.ts";

export const GET = guildRoute(async (request, { guildId }) => {
  const parsed = parseAppealListQuery(new URL(request.url), guildId);
  if (!parsed.ok) return jsonError(parsed.error);
  const appeals = listAppeals(parsed.value);
  const ids = appeals.flatMap(appeal => appeal.reviewed_by ? [appeal.user_id, appeal.reviewed_by] : [appeal.user_id]);
  const names = await guildMemberNamesFor(guildId, ids).catch(() => new Map<string, string>());
  return NextResponse.json<AppealsListDto>({ appeals: appeals.map(appeal => toAppealDto(appeal, names)) });
});
