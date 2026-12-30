import type { RequestHandler } from "@sveltejs/kit";
import { jsonError } from "#lib/json.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { SETTINGS_SECTIONS } from "#settings/index.ts";

const getRoutes = new Map<string, RequestHandler>();
const putRoutes = new Map<string, RequestHandler>();
for (const [key, section] of Object.entries(SETTINGS_SECTIONS)) {
  if (key === "welcome") continue;
  getRoutes.set(key, settingsGetRoute(section as never));
  putRoutes.set(key, settingsPutRoute(section as never));
}

export const GET: RequestHandler = event => getRoutes.get(event.params.section ?? "")?.(event) ?? jsonError("Не найдено.", 404);
export const PUT: RequestHandler = event => putRoutes.get(event.params.section ?? "")?.(event) ?? jsonError("Не найдено.", 404);
