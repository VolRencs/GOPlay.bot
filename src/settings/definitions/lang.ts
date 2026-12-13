import { langQueries } from "#db/statements.ts";
import { parseLangInput } from "#contracts/dashboard.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { invalidateGuildLang } from "#lib/i18n/bot.ts";
import { langState, langView } from "#lib/settings-views.ts";
import type { SettingsSection } from "../types.ts";

export const langSection: SettingsSection<string> = {
  key: "lang",
  load: guildId => langState(guildId),
  get: guildId => ({ lang: langState(guildId).state }),
  parse: body => parseLangInput(body),
  view: langView,
  save: (guildId, lang) => {
    langQueries.update.run(lang, guildId, lang);
    invalidateGuildLang(guildId);
  },
  section: AUDIT_SECTION.settings,
  prefix: "Язык сообщений бота: ",
};
