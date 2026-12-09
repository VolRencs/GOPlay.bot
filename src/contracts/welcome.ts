import { isSnowflake } from "../lib/ids.ts";
import { jsonError, type ParseResult } from "../lib/json.ts";
import { parseImageConfig, type WelcomeImageConfig } from "../lib/welcome.ts";

export type WelcomeDomain = {
  enabled: number;
  channel_id: string | null;
  message: string;
  image_enabled: number;
  background_path: string | null;
  image_config_json: string;
  goodbye_enabled: number;
  goodbye_channel_id: string | null;
  goodbye_message: string;
};

export type WelcomeDto = {
  enabled: boolean;
  channelId: string | null;
  message: string;
  imageEnabled: boolean;
  backgroundPath: string | null;
  imageConfig: WelcomeImageConfig;
  goodbyeEnabled: boolean;
  goodbyeChannelId: string | null;
  goodbyeMessage: string;
};

type WelcomeInput = Omit<WelcomeDto, "backgroundPath">;

export const welcomeDefaults: WelcomeDto = Object.freeze({
  enabled: false,
  channelId: null,
  message: "Добро пожаловать, {user}!",
  imageEnabled: false,
  backgroundPath: null,
  imageConfig: Object.freeze(parseImageConfig("{}")),
  goodbyeEnabled: false,
  goodbyeChannelId: null,
  goodbyeMessage: "До встречи, {username}!",
});

export function toDto(domain: WelcomeDomain): WelcomeDto {
  return {
    enabled: Boolean(domain.enabled),
    channelId: domain.channel_id,
    message: domain.message,
    imageEnabled: Boolean(domain.image_enabled),
    backgroundPath: domain.background_path,
    imageConfig: parseImageConfig(domain.image_config_json),
    goodbyeEnabled: Boolean(domain.goodbye_enabled),
    goodbyeChannelId: domain.goodbye_channel_id,
    goodbyeMessage: domain.goodbye_message,
  };
}

export function parseWelcomeInput(body: unknown): ParseResult<WelcomeDto> {
  const value = body as Partial<WelcomeDto> | null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, response: jsonError("Некорректный запрос.") };
  if (typeof value.message !== "string" || typeof value.goodbyeMessage !== "string" || value.message.length > 2000 || value.goodbyeMessage.length > 2000) return { ok: false, response: jsonError("Текст сообщения не должен превышать 2000 символов.") };
  if (typeof value.enabled !== "boolean" || typeof value.goodbyeEnabled !== "boolean" || typeof value.imageEnabled !== "boolean") return { ok: false, response: jsonError("Некорректный запрос.") };
  if ((value.enabled && !value.channelId) || (value.goodbyeEnabled && !value.goodbyeChannelId)) return { ok: false, response: jsonError("Для включённого события выберите канал.") };
  if ((value.channelId && (typeof value.channelId !== "string" || !isSnowflake(value.channelId))) || (value.goodbyeChannelId && (typeof value.goodbyeChannelId !== "string" || !isSnowflake(value.goodbyeChannelId)))) {
    return { ok: false, response: jsonError("Некорректный канал.") };
  }
  const channelId = value.channelId || null, goodbyeChannelId = value.goodbyeChannelId || null;
  return {
    ok: true,
    value: {
      enabled: value.enabled,
      channelId,
      message: value.message,
      imageEnabled: value.imageEnabled,
      imageConfig: parseImageConfig(value.imageConfig),
      goodbyeEnabled: value.goodbyeEnabled,
      goodbyeChannelId,
      goodbyeMessage: value.goodbyeMessage,
      backgroundPath: null,
    },
  };
}

export function fromDto(dto: WelcomeInput): WelcomeDomain {
  return {
    enabled: Number(dto.enabled),
    channel_id: dto.channelId,
    message: dto.message,
    image_enabled: Number(dto.imageEnabled),
    background_path: null,
    image_config_json: JSON.stringify(dto.imageConfig),
    goodbye_enabled: Number(dto.goodbyeEnabled),
    goodbye_channel_id: dto.goodbyeChannelId,
    goodbye_message: dto.goodbyeMessage,
  };
}
