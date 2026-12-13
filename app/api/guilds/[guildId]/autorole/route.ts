import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { autoroleSection } from "#settings/index.ts";

export const GET = settingsGetRoute(autoroleSection);
export const PUT = settingsPutRoute(autoroleSection);
