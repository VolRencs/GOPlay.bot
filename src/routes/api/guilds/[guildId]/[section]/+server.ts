import type { RequestHandler } from "@sveltejs/kit";
import { guildRoute } from "#lib/guild-access.ts";
import { jsonError } from "#lib/json.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { SETTINGS_SECTIONS } from "#settings/index.ts";

const getRoutes: Record<string, RequestHandler> = {
  achievements: settingsGetRoute(SETTINGS_SECTIONS.achievements),
  autorole: settingsGetRoute(SETTINGS_SECTIONS.autorole),
  lang: settingsGetRoute(SETTINGS_SECTIONS.lang),
  levels: settingsGetRoute(SETTINGS_SECTIONS.levels),
  logging: settingsGetRoute(SETTINGS_SECTIONS.logging),
  music: settingsGetRoute(SETTINGS_SECTIONS.music),
  tempchannels: settingsGetRoute(SETTINGS_SECTIONS.tempchannels),
};

const putRoutes: Record<string, RequestHandler> = {
  achievements: settingsPutRoute(SETTINGS_SECTIONS.achievements),
  autorole: settingsPutRoute(SETTINGS_SECTIONS.autorole),
  lang: settingsPutRoute(SETTINGS_SECTIONS.lang),
  levels: settingsPutRoute(SETTINGS_SECTIONS.levels),
  logging: settingsPutRoute(SETTINGS_SECTIONS.logging),
  music: settingsPutRoute(SETTINGS_SECTIONS.music),
  tempchannels: settingsPutRoute(SETTINGS_SECTIONS.tempchannels),
};

const notFoundPut = guildRoute(async () => jsonError("Не найдено.", 404));

export const GET: RequestHandler = event => (getRoutes[event.params.section ?? ""] ?? (() => jsonError("Не найдено.", 404)))(event);
export const PUT: RequestHandler = event => (putRoutes[event.params.section ?? ""] ?? notFoundPut)(event);
