import type { RequestHandler } from "@sveltejs/kit";
import { guildRoute } from "#lib/guild-access.ts";
import { jsonError } from "#lib/json.ts";
import { settingsGetRoute, settingsPutRoute, type SettingsSection } from "#lib/settings-route.ts";
import { SETTINGS_SECTIONS } from "#settings/index.ts";

const sectionEntries = Object.entries(SETTINGS_SECTIONS)
  .filter(([key]) => key !== "welcome") as [string, SettingsSection<unknown>][];

const getRoutes: Record<string, RequestHandler> = Object.fromEntries(sectionEntries.map(([key, section]) => [key, settingsGetRoute(section)]));
const putRoutes: Record<string, RequestHandler> = Object.fromEntries(sectionEntries.map(([key, section]) => [key, settingsPutRoute(section)]));
const notFoundPut = guildRoute(async () => jsonError("Не найдено.", 404));

export const GET: RequestHandler = event => (getRoutes[event.params.section ?? ""] ?? (() => jsonError("Не найдено.", 404)))(event);
export const PUT: RequestHandler = event => (putRoutes[event.params.section ?? ""] ?? notFoundPut)(event);
