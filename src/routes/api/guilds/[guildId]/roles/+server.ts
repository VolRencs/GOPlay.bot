import { guildRoute } from "#lib/guild-access.ts";
import { json } from "#lib/json.ts";
import { readJsonOrThrow } from "#lib/http.ts";
import type { RolePanelInput, RolePanelRowDto } from "#contracts/roles.ts";
import { deleteRolePanel, listRolePanels, saveRolePanel } from "#lib/roles.ts";

export const GET = guildRoute(async (_, { guildId }) => json<RolePanelRowDto[]>(listRolePanels(guildId)));

export const POST = guildRoute(async (request, { guildId, user }) => {
  const value = await readJsonOrThrow<RolePanelInput>(request);
  return json(await saveRolePanel(guildId, user, value));
});

export const DELETE = guildRoute(async (request, { guildId, user }) => {
  const id = Number(new URL(request.url).searchParams.get("id"));
  return json(await deleteRolePanel(guildId, user, id));
});
