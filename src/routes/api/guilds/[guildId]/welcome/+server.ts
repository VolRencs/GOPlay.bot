import { guildRoute } from "#lib/guild-access.ts";
import { ApiError, json } from "#lib/json.ts";
import { readFormDataOrThrow, rejectOversized } from "#lib/http.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { clearWelcomeBackground, uploadWelcomeBackground } from "#lib/welcome-service.ts";
import { welcomeSection } from "#settings/index.ts";

export const GET = settingsGetRoute(welcomeSection);
export const PUT = settingsPutRoute(welcomeSection);

export const DELETE = guildRoute(async (_request, { guildId, user }) => json(await clearWelcomeBackground(guildId, user)));

export const POST = guildRoute(async (request, { guildId, user }) => {
  rejectOversized(request, 6 * 1024 * 1024);
  const form = await readFormDataOrThrow(request);
  const file = form.get("background");
  if (!(file instanceof File)) throw new ApiError(400, "Выберите изображение");
  return json(await uploadWelcomeBackground(guildId, user, file));
});
