import { fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { accessFrom } from "#lib/guild-access.ts";
import { configuredGuilds, isAllowedAccount, type DashboardGuild } from "#lib/guild-access.ts";
import { DiscordRateLimitError } from "#lib/discord-api.ts";
import { discordInviteUrl } from "#lib/constants.ts";
import { loadProfile, readPreferences, setNotificationPreferences, setRankCardPreference, setThemePreference } from "#lib/user-preferences.ts";

const SECTIONS = ["servers", "profile", "admin", "settings"] as const;
type Section = (typeof SECTIONS)[number];

function parseSection(value: string | null): Section {
  return SECTIONS.find(section => section === value) ?? "servers";
}

async function requireSession(locals: App.Locals) {
  const resolved = await locals.session();
  if (!resolved) redirect(303, "/login");
  return resolved;
}

async function resolveAccount(locals: App.Locals) {
  const resolved = await requireSession(locals);
  const access = await accessFrom(resolved);
  return { resolved, access, discordId: resolved.discordAccount?.accountId ?? "" };
}

async function resolveActionAccount(locals: App.Locals) {
  const resolved = await requireSession(locals);
  return {
    allowed: isAllowedAccount(resolved.discordAccount),
    discordId: resolved.discordAccount?.accountId ?? "",
  };
}

export const load: PageServerLoad = async ({ locals, url }) => {
  const { resolved, access, discordId } = await resolveAccount(locals);
  const section = parseSection(url.searchParams.get("section"));

  let guilds: DashboardGuild[] = [];
  let loadError = "";
  if (access.allowed && section === "servers") {
    try { guilds = await configuredGuilds(resolved.requestHeaders, resolved.discordAccount?.id); }
    catch (error) {
      loadError = error instanceof DiscordRateLimitError
        ? "Discord временно ограничил запросы. Обновите страницу через несколько секунд."
        : "Не удалось получить список серверов. Обновите страницу.";
    }
  }

  return {
    access,
    guilds,
    loadError,
    inviteUrl: discordInviteUrl(),
    section,
    preferences: access.allowed ? readPreferences(discordId) : null,
    profile: access.allowed && section === "profile" && discordId ? loadProfile(discordId) : null,
  };
};

export const actions = {
  setTheme: async ({ request, locals }) => {
    const { allowed, discordId } = await resolveActionAccount(locals);
    if (!allowed || !discordId) return fail(403, { error: "У этого аккаунта нет доступа к панели." });
    const theme = String((await request.formData()).get("theme") ?? "");
    if (!setThemePreference(discordId, theme)) return fail(400, { error: "Неизвестная тема." });
    return { saved: "Тема сохранена." };
  },
  saveNotifications: async ({ request, locals }) => {
    const { allowed, discordId } = await resolveActionAccount(locals);
    if (!allowed || !discordId) return fail(403, { error: "У этого аккаунта нет доступа к панели." });
    const form = await request.formData();
    setNotificationPreferences(discordId, {
      dmLevels: form.get("dmLevels") === "on",
      dmEvents: form.get("dmEvents") === "on",
      dmAppeals: form.get("dmAppeals") === "on",
    });
    return { saved: "Настройки уведомлений сохранены." };
  },
  setRankCard: async ({ request, locals }) => {
    const { allowed, discordId } = await resolveActionAccount(locals);
    if (!allowed || !discordId) return fail(403, { error: "У этого аккаунта нет доступа к панели." });
    const card = String((await request.formData()).get("card") ?? "");
    if (!setRankCardPreference(discordId, card)) return fail(400, { error: "Этот стиль карточки ещё не открыт." });
    return { saved: "Стиль карточки сохранён." };
  },
} satisfies Actions;
