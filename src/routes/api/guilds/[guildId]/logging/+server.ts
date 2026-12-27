import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { loggingSection } from "#settings/index.ts";

export const GET = settingsGetRoute(loggingSection);
export const PUT = settingsPutRoute(loggingSection);
