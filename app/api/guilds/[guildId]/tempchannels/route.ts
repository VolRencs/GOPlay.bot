import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { tempchannelsSection } from "#settings/index.ts";

export const GET = settingsGetRoute(tempchannelsSection);
export const PUT = settingsPutRoute(tempchannelsSection);
