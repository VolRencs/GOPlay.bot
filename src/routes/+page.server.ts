import type { PageServerLoad } from "./$types";
import { accountAccess } from "#lib/guild-access.ts";
import { discordInviteUrl } from "#lib/constants.ts";

export const load: PageServerLoad = async ({ locals }) => {
  const access = await accountAccess(await locals.session());
  return { access, inviteUrl: discordInviteUrl() };
};
