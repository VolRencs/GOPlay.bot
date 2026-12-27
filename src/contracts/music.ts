import { clampMusicSeconds, DEFAULT_MUSIC_LEAVE_SECONDS, MAX_MUSIC_LEAVE_SECONDS, MIN_MUSIC_LEAVE_SECONDS } from "../lib/constants.ts";
import { isSnowflake } from "../lib/ids.ts";
import type { ParseResult } from "../lib/json.ts";

export type MusicDomain = {
  command_channel_id: string | null;
  voice_channel_ids: string[];
  allowed_role_ids: string[];
  leave_after_seconds: number;
  playlists_enabled: boolean;
  playlist_role_ids: string[];
};

export type MusicDto = {
  commandChannelId: string | null;
  voiceChannelIds: string[];
  allowedRoleIds: string[];
  leaveAfterSeconds: number;
  playlistsEnabled: boolean;
  playlistRoleIds: string[];
};

export const musicDefaults: MusicDto = {
  commandChannelId: null,
  voiceChannelIds: [],
  allowedRoleIds: [],
  leaveAfterSeconds: DEFAULT_MUSIC_LEAVE_SECONDS,
  playlistsEnabled: true,
  playlistRoleIds: [],
};

export function toDto(domain: MusicDomain): MusicDto {
  return {
    commandChannelId: domain.command_channel_id,
    voiceChannelIds: [...domain.voice_channel_ids],
    allowedRoleIds: [...domain.allowed_role_ids],
    leaveAfterSeconds: domain.leave_after_seconds,
    playlistsEnabled: domain.playlists_enabled,
    playlistRoleIds: [...domain.playlist_role_ids],
  };
}

export function normalize(dto: MusicDto): MusicDto {
  return {
    commandChannelId: dto.commandChannelId || null,
    voiceChannelIds: [...new Set(dto.voiceChannelIds)],
    allowedRoleIds: [...new Set(dto.allowedRoleIds)],
    leaveAfterSeconds: dto.leaveAfterSeconds === 0 ? 0 : clampMusicSeconds(Math.round(dto.leaveAfterSeconds) || DEFAULT_MUSIC_LEAVE_SECONDS),
    playlistsEnabled: dto.playlistsEnabled,
    playlistRoleIds: [...new Set(dto.playlistRoleIds)],
  };
}

const isValidCommandChannel = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === "string" && (value === "" || isSnowflake(value)));

export function parseMusicInput(body: unknown, current: MusicDto): ParseResult<MusicDto> {
  const value = body as Partial<MusicDto> | null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "Некорректное тело запроса." };

  const ids = value.voiceChannelIds ?? current.voiceChannelIds;
  const roles = value.allowedRoleIds ?? current.allowedRoleIds;
  if (!Array.isArray(ids) || !Array.isArray(roles)) return { ok: false, error: "Некорректный список каналов или ролей." };
  if (!ids.every(id => isSnowflake(id)) || !roles.every(role => isSnowflake(role))) return { ok: false, error: "Некорректный ID канала или роли." };
  if (ids.length > 50 || roles.length > 50) return { ok: false, error: "Слишком много каналов или ролей: максимум 50." };
  if (new Set(ids).size !== ids.length) return { ok: false, error: "Голосовые каналы повторяются." };
  const playlistRoles = value.playlistRoleIds ?? current.playlistRoleIds;
  if (!Array.isArray(playlistRoles) || !playlistRoles.every(role => isSnowflake(role))) return { ok: false, error: "Некорректный ID роли для плейлистов." };
  if (playlistRoles.length > 50) return { ok: false, error: "Слишком много ролей плейлистов: максимум 50." };
  const playlistsEnabled = value.playlistsEnabled === undefined ? current.playlistsEnabled : value.playlistsEnabled;
  if (typeof playlistsEnabled !== "boolean") return { ok: false, error: "Некорректная настройка плейлистов." };

  const secondsRaw = value.leaveAfterSeconds === undefined ? current.leaveAfterSeconds : value.leaveAfterSeconds;
  if (typeof secondsRaw !== "number" || !Number.isInteger(secondsRaw)
    || (secondsRaw !== 0 && (secondsRaw < MIN_MUSIC_LEAVE_SECONDS || secondsRaw > MAX_MUSIC_LEAVE_SECONDS))) {
    return { ok: false, error: "Некорректный таймаут." };
  }
  const leaveAfterSeconds = secondsRaw;

  const rawCommandChannel = value.commandChannelId === undefined ? current.commandChannelId : value.commandChannelId;
  if (!isValidCommandChannel(rawCommandChannel ?? null)) return { ok: false, error: "Некорректный ID канала." };
  const commandChannelId = rawCommandChannel ? rawCommandChannel : null;

  return {
    ok: true,
    value: {
      commandChannelId,
      voiceChannelIds: ids,
      allowedRoleIds: [...new Set(roles)],
      leaveAfterSeconds,
      playlistsEnabled,
      playlistRoleIds: [...new Set(playlistRoles)],
    },
  };
}

export function fromDto(dto: MusicDto): MusicDomain {
  return {
    command_channel_id: dto.commandChannelId,
    voice_channel_ids: [...dto.voiceChannelIds],
    allowed_role_ids: [...dto.allowedRoleIds],
    leave_after_seconds: dto.leaveAfterSeconds,
    playlists_enabled: dto.playlistsEnabled,
    playlist_role_ids: [...dto.playlistRoleIds],
  };
}
