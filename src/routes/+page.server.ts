import type { PageServerLoad } from "./$types";
import { accountAccess } from "#lib/access.ts";
import { discordInviteUrl } from "#lib/constants.ts";

export const load: PageServerLoad = async ({ request, locals }) => {
  const access = await accountAccess(request.headers, await locals.session());
  return { access, inviteUrl: discordInviteUrl() };
};
