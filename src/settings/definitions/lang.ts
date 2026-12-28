import { langQueries } from "#db/statements.ts";
import { parseLangInput } from "#contracts/dashboard.ts";
import { AUDIT_SECTION } from "#lib/labels.ts";
import { langState, langView } from "#lib/settings-views.ts";
import type { SettingsSection } from "#lib/settings-route.ts";

export const langSection: SettingsSection<string> = {
  key: "lang",
  load: langState,
  get: guildId => ({ lang: langState(guildId).state }),
  parse: parseLangInput,
  view: langView,
  save: (guildId, lang) => {
    langQueries.update.run(lang, guildId, lang);
  },
  section: AUDIT_SECTION.settings,
  prefix: "Язык сообщений бота: ",
};
