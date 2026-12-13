import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { musicSection } from "#settings/index.ts";

export const GET = settingsGetRoute(musicSection);
export const PUT = settingsPutRoute(musicSection);
