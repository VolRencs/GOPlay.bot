import { fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { accessFrom } from "#lib/guild-access.ts";
import { configuredGuilds, isAllowedAccount, type DashboardGuild } from "#lib/guild-access.ts";
import { DiscordRateLimitError } from "#lib/discord-api.ts";
import { discordInviteUrl } from "#lib/constants.ts";
import { userPreferencesQueries, profileQueries } from "#db/statements.ts";
import { DEFAULT_THEME, isThemeId } from "#lib/themes.ts";
import type { ProfileData, UserPreferencesDto } from "#contracts/dashboard.ts";

const SECTIONS = ["servers", "profile", "admin", "settings"] as const;
type Section = (typeof SECTIONS)[number];

function parseSection(value: string | null): Section {
  return SECTIONS.find(section => section === value) ?? "servers";
}

function readPreferences(discordId: string): UserPreferencesDto {
  const row = discordId ? userPreferencesQueries.get.get(discordId) : undefined;
  return {
    theme: row && isThemeId(row.theme) ? row.theme : DEFAULT_THEME,
    dmLevels: row ? Boolean(row.dm_levels) : true,
    dmEvents: row ? Boolean(row.dm_events) : true,
    dmAppeals: row ? Boolean(row.dm_appeals) : true,
  };
}

function eventTitle(embedJson: string): string {
  try {
    const title = (JSON.parse(embedJson) as { title?: unknown }).title;
    if (typeof title === "string" && title.trim()) return title;
  } catch { /* повреждённый embed — используем заголовок по умолчанию */ }
  return "Без названия";
}

function loadProfile(discordId: string): ProfileData {
  return {
    levels: profileQueries.levels.all(discordId),
    activity: profileQueries.activity.all(discordId),
    moderation: profileQueries.moderation.all(discordId),
    appeals: profileQueries.appeals.all(discordId),
    events: profileQueries.events.all(discordId).map(row => ({
      id: row.id,
      guildId: row.guildId,
      guildName: row.guildName,
      title: eventTitle(row.embedJson),
      scheduledAt: row.scheduledAt,
      status: row.status,
      waitlist: Boolean(row.waitlist),
    })),
  };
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
    if (!isThemeId(theme)) return fail(400, { error: "Неизвестная тема." });
    const now = Date.now();
    userPreferencesQueries.setTheme.run(discordId, theme, now, now);
    return { saved: "Тема сохранена." };
  },
  saveNotifications: async ({ request, locals }) => {
    const { allowed, discordId } = await resolveActionAccount(locals);
    if (!allowed || !discordId) return fail(403, { error: "У этого аккаунта нет доступа к панели." });
    const form = await request.formData();
    const now = Date.now();
    userPreferencesQueries.setNotifications.run(
      discordId,
      +(form.get("dmLevels") === "on"),
      +(form.get("dmEvents") === "on"),
      +(form.get("dmAppeals") === "on"),
      now,
      now,
    );
    return { saved: "Настройки уведомлений сохранены." };
  },
} satisfies Actions;
