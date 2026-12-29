import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, setHeaders }) => {
  setHeaders({ "cache-control": "private, no-store" });
  return { theme: await locals.theme() };
};
