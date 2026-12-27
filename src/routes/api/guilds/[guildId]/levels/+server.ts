import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { levelsSection } from "#settings/index.ts";

export const GET = settingsGetRoute(levelsSection);
export const PUT = settingsPutRoute(levelsSection);
