import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { readFormDataJsonOrThrow } from "#lib/http.ts";
import { rejectOversized } from "#lib/uploads.ts";
import type { EmbedsGetDto } from "#contracts/embeds.ts";
import { deleteEmbed, getEmbeds, saveEmbed, verifyEmbedSendings, type EmbedRequestData } from "#lib/embeds.ts";

export const GET = guildRoute(async (_request, { guildId }) => json<EmbedsGetDto>(getEmbeds(guildId)));

export const PATCH = guildRoute(async (_request, { guildId }) => json<EmbedsGetDto>(await verifyEmbedSendings(guildId)));

export const POST = guildRoute(async (request, { guildId, user }) => {
  const oversized = rejectOversized(request);
  if (oversized) return oversized;
  const { form, data } = await readFormDataJsonOrThrow<EmbedRequestData>(request, "Не удалось прочитать данные сообщения. Попробуйте выбрать изображение заново.");
  return json(await saveEmbed(guildId, user, form, data));
});

export const DELETE = guildRoute(async (request, { guildId, user }) => json(await deleteEmbed(guildId, user, new URL(request.url).searchParams)));
