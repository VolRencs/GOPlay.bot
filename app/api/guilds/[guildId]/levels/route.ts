import { stmt } from "#db/statements.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { levelsState, levelsView } from "#lib/settings-views.ts";
import { fromDto as fromLevelsDto, parseLevelsInput, type LevelsDto } from "#contracts/levels.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";

export const GET = settingsGetRoute(guildId => levelsState(guildId).state);

export const PUT = settingsPutRoute<LevelsDto>({
  load: guildId => levelsState(guildId),
  parse: body => parseLevelsInput(body),
  validate: async (guildId, value) => {
    const notify = value.settings.notifyMode === "channel"
      ? await validateResources(guildId, { channels: { ids: [value.settings.notifyChannelId], types: CHANNEL_TYPES.text } })
      : { ok: true as const };
    if (!notify.ok) return resourceError(notify);
    const ignoredChannels = await validateResources(guildId, { channels: { ids: value.settings.ignoredChannelIds } });
    if (!ignoredChannels.ok) return resourceError(ignoredChannels);
    const ignoredRoles = await validateResources(guildId, { roles: { ids: value.settings.ignoredRoleIds } });
    if (!ignoredRoles.ok) return resourceError(ignoredRoles);
    const rewardRoles = await validateResources(guildId, { roles: { ids: value.rewards.map(reward => reward.roleId), assignable: true } });
    if (!rewardRoles.ok) return resourceError(rewardRoles);
    return null;
  },
  view: levelsView,
  save: (guildId, state) => {
    const domain = fromLevelsDto(state);
    stmt.levelSettingsUpsert.run({
      guild_id: guildId,
      enabled: +domain.settings.enabled,
      xp_per_message: domain.settings.xp_per_message,
      message_cooldown_seconds: domain.settings.message_cooldown_seconds,
      min_message_length: domain.settings.min_message_length,
      xp_per_voice_minute: domain.settings.xp_per_voice_minute,
      base_xp: domain.settings.base_xp,
      growth_percent: domain.settings.growth_percent,
      ignored_channel_ids_json: JSON.stringify(domain.settings.ignored_channel_ids),
      ignored_role_ids_json: JSON.stringify(domain.settings.ignored_role_ids),
      notify_mode: domain.settings.notify_mode,
      notify_channel_id: domain.settings.notify_channel_id,
    });
    stmt.levelRewardsDelete.run(guildId);
    for (const reward of domain.rewards) stmt.levelRewardsInsert.run(guildId, reward.level, reward.role_id);
  },
  section: AUDIT_SECTION.levels,
  sortArrays: true,
  prefix: "Система уровней: ",
});
