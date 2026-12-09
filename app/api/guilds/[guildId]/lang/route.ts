import { invalidateGuildLang } from "#lib/i18n/bot.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { langState, langView } from "#lib/settings-views.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { langQueries } from "#db/queries.ts";
import { parseLangInput } from "#contracts/dashboard.ts";

export const GET = settingsGetRoute(guildId => ({ lang: langState(guildId).state }));

export const PUT = settingsPutRoute<string>({
  load: guildId => langState(guildId),
  parse: body => parseLangInput(body),
  view: langView,
  save: (guildId, lang) => {
    if (langQueries.update.run(lang, guildId, lang).changes > 0) invalidateGuildLang(guildId);
  },
  section: AUDIT_SECTION.settings,
  prefix: "Язык сообщений бота: ",
});
