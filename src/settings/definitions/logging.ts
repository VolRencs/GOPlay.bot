import { loggingQueries } from "#db/statements.ts";
import { parseLoggingInput, type LoggingDto } from "#contracts/logging.ts";
import { AUDIT_SECTION } from "#lib/labels.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";
import { loggingState, loggingView } from "#lib/settings-views.ts";
import type { SettingsSection } from "#lib/settings-route.ts";

export const loggingSection: SettingsSection<LoggingDto> = {
  key: "logging",
  load: loggingState,
  parse: parseLoggingInput,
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
