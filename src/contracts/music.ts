import { clampMusicSeconds, DEFAULT_MUSIC_LEAVE_SECONDS, MAX_MUSIC_LEAVE_SECONDS, MIN_MUSIC_LEAVE_SECONDS } from "../lib/constants.ts";
import { isSnowflake } from "../lib/ids.ts";
import type { ParseResult } from "../lib/json.ts";
import { field, parseSchema } from "./fields.ts";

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

const parseMusicIds = (value: unknown, fallback: string[]): ParseResult<string[]> => {
  const source = value === undefined || value === null ? fallback : value;
  if (!Array.isArray(source)) return { ok: false, error: "Некорректный список каналов или ролей." };
  if (!source.every(isSnowflake)) return { ok: false, error: "Некорректный ID канала или роли." };
  if (source.length > 50) return { ok: false, error: "Слишком много каналов или ролей: максимум 50." };
  return { ok: true, value: source as string[] };
};

function musicSchema(current: MusicDto) {
  return {
    voiceChannelIds: field.custom<string[]>(value => {
      const parsed = parseMusicIds(value, current.voiceChannelIds);
      if (!parsed.ok) return parsed;
      if (new Set(parsed.value).size !== parsed.value.length) return { ok: false, error: "Голосовые каналы повторяются." };
      return parsed;
    }),
    allowedRoleIds: field.custom<string[]>(value => {
      const parsed = parseMusicIds(value, current.allowedRoleIds);
      return parsed.ok ? { ok: true, value: [...new Set(parsed.value)] } : parsed;
    }),
    playlistRoleIds: field.custom<string[]>(value => {
      const source = value === undefined || value === null ? current.playlistRoleIds : value;
      if (!Array.isArray(source) || !source.every(isSnowflake)) return { ok: false, error: "Некорректный ID роли для плейлистов." };
      if (source.length > 50) return { ok: false, error: "Слишком много ролей плейлистов: максимум 50." };
      return { ok: true, value: [...new Set(source as string[])] };
    }),
    playlistsEnabled: field.custom<boolean>(value => {
      const raw = value === undefined ? current.playlistsEnabled : value;
      return typeof raw === "boolean" ? { ok: true, value: raw } : { ok: false, error: "Некорректная настройка плейлистов." };
    }),
    leaveAfterSeconds: field.custom<number>(value => {
      const raw = value === undefined ? current.leaveAfterSeconds : value;
      if (typeof raw !== "number" || !Number.isInteger(raw)
        || (raw !== 0 && (raw < MIN_MUSIC_LEAVE_SECONDS || raw > MAX_MUSIC_LEAVE_SECONDS))) {
        return { ok: false, error: "Некорректный таймаут." };
      }
      return { ok: true, value: raw };
    }),
    commandChannelId: field.custom<string | null>(value => {
      const raw = value === undefined ? current.commandChannelId : value;
      if (raw === undefined || raw === null || raw === "") return { ok: true, value: null };
      return typeof raw === "string" && isSnowflake(raw) ? { ok: true, value: raw } : { ok: false, error: "Некорректный ID канала." };
    }),
  };
}

export function parseMusicInput(body: unknown, current: MusicDto): ParseResult<MusicDto> {
  const parsed = parseSchema(body, musicSchema(current), "Некорректное тело запроса.");
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  return {
    ok: true,
    value: {
      commandChannelId: value.commandChannelId,
      voiceChannelIds: value.voiceChannelIds,
      allowedRoleIds: value.allowedRoleIds,
      leaveAfterSeconds: value.leaveAfterSeconds,
      playlistsEnabled: value.playlistsEnabled,
      playlistRoleIds: value.playlistRoleIds,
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
