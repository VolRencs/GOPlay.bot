import { tempchannelQueries } from "#db/queries.ts";
import { stmt } from "#db/statements.ts";
import { toDto as toTempPresetDto, parseTempchannelsInput, type TempPutBody } from "#contracts/tempchannels.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { tempchannelsState, tempchannelsView } from "#lib/settings-views.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";

export const GET = settingsGetRoute(guildId => tempchannelsState(guildId).state);

export const PUT = settingsPutRoute<TempPutBody>({
  load: tempchannelsState,
  parse: body => parseTempchannelsInput(body),
  validate: async (guildId, value) => {
    const categories = await validateResources(guildId, {
      channels: { ids: value.presets.map(preset => preset.config.categoryId), types: CHANNEL_TYPES.category },
    });
    if (!categories.ok) return resourceError(categories);
    const triggers = await validateResources(guildId, {
      channels: { ids: value.presets.flatMap(preset => preset.triggerChannelIds), types: CHANNEL_TYPES.voice },
    });
    return triggers.ok ? null : resourceError(triggers);
  },
  view: tempchannelsView,
  save: (guildId, value) => {
    const timestamp = Date.now();
    tempchannelQueries.delete.run(guildId);
    for (const preset of value.presets) {
      tempchannelQueries.insert.run(guildId, preset.name, JSON.stringify(preset.triggerChannelIds), preset.config.categoryId, preset.config.nameTemplate, preset.config.userLimit, preset.config.canRename ? 1 : 0, preset.config.canManageAccess ? 1 : 0, preset.config.canClose ? 1 : 0, timestamp);
    }
  },
  respond: guildId => ({ presets: stmt.tempPresets.all(guildId).map(toTempPresetDto) }),
  section: AUDIT_SECTION.tempchannels,
  prefix: "Шаблоны: ",
});
