import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { readFormDataJsonOrThrow } from "#lib/http.ts";
import { parsePagination } from "#lib/format.ts";
import { rejectOversized } from "#lib/uploads.ts";
import type { EventListDto } from "#contracts/events.ts";
import { deleteGuildEvent, listGuildEvents, saveGuildEvent } from "#lib/events/service.ts";

export const GET = guildRoute(async (request, { guildId }) => {
  const { limit, offset } = parsePagination(new URL(request.url).searchParams, { defaultLimit: 50 });
  return json<EventListDto>(await listGuildEvents(guildId, limit, offset));
});

export const POST = guildRoute(async (request, { guildId, user }) => {
  const oversized = rejectOversized(request);
  if (oversized) return oversized;
  const { form, data } = await readFormDataJsonOrThrow<Record<string, unknown>>(request, "Не удалось прочитать данные события.");
  return json(await saveGuildEvent(guildId, user, form, data));
});

export const DELETE = guildRoute(async (request, { guildId, user }) => {
  const url = new URL(request.url);
  return json(await deleteGuildEvent(guildId, user, url.searchParams.get("id") ?? "", url.searchParams.get("participant")));
});
