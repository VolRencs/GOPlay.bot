import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { accountAccess } from "#lib/access.ts";

export const load: PageServerLoad = async ({ request }) => {
  const access = await accountAccess(request.headers);
  if (!access.authenticated) redirect(303, "/login");
  return { access };
};
