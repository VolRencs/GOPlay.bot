import { welcomeQueries } from "#db/statements.ts";
import { fromDto, parseWelcomeInput, type WelcomeDto } from "#contracts/welcome.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";
import { welcomeState, welcomeView } from "#lib/settings-views.ts";
import type { SettingsSection } from "../types.ts";

export const welcomeSection: SettingsSection<WelcomeDto> = {
  key: "welcome",
  load: guildId => welcomeState(guildId),
  parse: body => parseWelcomeInput(body),
  validate: async (guildId, value) => {
    const result = await validateResources(guildId, {
      channels: { ids: [value.enabled ? value.channelId : null, value.goodbyeEnabled ? value.goodbyeChannelId : null], types: CHANNEL_TYPES.text },
    });
    return result.ok ? null : resourceError(result);
  },
  view: welcomeView,
  save: (guildId, state) => {
    const row = fromDto(state);
    welcomeQueries.upsert.run({
      guild_id: guildId,
      enabled: row.enabled,
      channel_id: row.channel_id,
      message: row.message,
      image_enabled: row.image_enabled,
      image_config_json: row.image_config_json,
      goodbye_enabled: row.goodbye_enabled,
      goodbye_channel_id: row.goodbye_channel_id,
      goodbye_message: row.goodbye_message,
    });
  },
  section: AUDIT_SECTION.welcome,
  prefix: "Приветствие: ",
  opaque: { "Настройки картинки": "изменены" },
  saveMissing: true,
};
