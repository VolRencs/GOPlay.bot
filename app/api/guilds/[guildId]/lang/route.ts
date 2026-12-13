import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { langSection } from "#settings/index.ts";

export const GET = settingsGetRoute(langSection);
export const PUT = settingsPutRoute(langSection);
