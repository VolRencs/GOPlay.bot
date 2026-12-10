import { invalidateMusicSettings } from "#lib/music-settings.ts";
import { musicQueries } from "#db/statements.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { musicState, musicView } from "#lib/settings-views.ts";
import { fromDto as fromMusicDto, parseMusicInput, type MusicDto } from "#contracts/music.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";

export const GET = settingsGetRoute(guildId => musicState(guildId).state);

export const PUT = settingsPutRoute<MusicDto>({
  load: guildId => musicState(guildId),
  parse: (body, _guildId, current) => parseMusicInput(body, current),
  validate: async (guildId, value) => {
    const channels = await validateResources(guildId, {
      channels: { ids: [value.commandChannelId], types: CHANNEL_TYPES.text },
    });
    if (!channels.ok) return resourceError(channels);
    const voice = await validateResources(guildId, {
      channels: { ids: value.voiceChannelIds, types: CHANNEL_TYPES.voice },
    });
    if (!voice.ok) return resourceError(voice);
    const roles = await validateResources(guildId, {
      roles: { ids: [...value.allowedRoleIds, ...(value.playlistsEnabled ? value.playlistRoleIds : [])] },
    });
    return roles.ok ? null : resourceError(roles);
  },
  view: musicView,
  save: (guildId, state) => {
    const row = fromMusicDto(state);
    musicQueries.upsert.run({
      guild_id: guildId,
      command_channel_id: row.command_channel_id,
      voice_channel_ids_json: JSON.stringify(row.voice_channel_ids),
      allowed_role_ids_json: JSON.stringify(row.allowed_role_ids),
      leave_after_seconds: row.leave_after_seconds,
      playlists_enabled: +row.playlists_enabled,
      playlist_role_ids_json: JSON.stringify(row.playlist_role_ids),
    });
    invalidateMusicSettings(guildId);
  },
  section: AUDIT_SECTION.music,
  sortArrays: true,
  prefix: "Настройки музыки: ",
  saveMissing: true,
});
