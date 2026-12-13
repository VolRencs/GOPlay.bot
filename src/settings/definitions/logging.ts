import { loggingQueries } from "#db/statements.ts";
import { parseLoggingInput, type LoggingDto } from "#contracts/logging.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";
import { loggingState, loggingView } from "#lib/settings-views.ts";
import type { SettingsSection } from "../types.ts";

export const loggingSection: SettingsSection<LoggingDto> = {
  key: "logging",
  load: guildId => loggingState(guildId),
  parse: body => parseLoggingInput(body),
  validate: async (guildId, value) => {
    const result = await validateResources(guildId, {
      channels: { ids: [value.channelId], types: CHANNEL_TYPES.text },
    });
    return result.ok ? null : resourceError(result);
  },
  view: loggingView,
  save: (guildId, state) => {
    loggingQueries.upsert.run({ guild_id: guildId, channel_id: state.channelId, categories_json: JSON.stringify(state.categories) });
  },
  section: AUDIT_SECTION.logging,
  prefix: "Журнал событий: ",
  saveMissing: true,
};
