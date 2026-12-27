import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { accessFrom } from "#lib/access.ts";
import { configuredGuilds, resolveSession, type DashboardGuild } from "#lib/guild-access.ts";
import { DiscordRateLimitError } from "#lib/discord-api.ts";
import { discordInviteUrl } from "#lib/constants.ts";
import { logger } from "#lib/logger.ts";

export const load: PageServerLoad = async ({ request }) => {
  let resolved: Awaited<ReturnType<typeof resolveSession>> = null;
  try { resolved = await resolveSession(request.headers); }
  catch (error) { logger.warn("[DASHBOARD] Не удалось получить сессию", error); }
  if (!resolved) redirect(303, "/login");
  const access = await accessFrom(resolved);

  let guilds: DashboardGuild[] = [];
  let loadError = "";
  if (access.allowed) {
    try { guilds = await configuredGuilds(resolved.requestHeaders, resolved.discordAccount?.id); }
    catch (error) {
      loadError = error instanceof DiscordRateLimitError
        ? "Discord временно ограничил запросы. Обновите страницу через несколько секунд."
        : "Не удалось получить список серверов. Обновите страницу.";
    }
  }

  return { access, guilds, loadError, inviteUrl: discordInviteUrl() };
};
