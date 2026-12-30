import { isSnowflake } from "../lib/ids.ts";
import type { ParseResult } from "../lib/json.ts";
import { field, parseSchema } from "./fields.ts";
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

const welcomeChannelField = field.custom<string | null>(value => {
  if (value === undefined || value === null || value === "") return { ok: true, value: null };
  return typeof value === "string" && isSnowflake(value) ? { ok: true, value } : { ok: false, error: "Некорректный канал." };
});

const welcomeSchema = {
  message: field.string(2000, "Текст сообщения не должен превышать 2000 символов."),
  goodbyeMessage: field.string(2000, "Текст сообщения не должен превышать 2000 символов."),
  enabled: field.boolean("Некорректный запрос."),
  goodbyeEnabled: field.boolean("Некорректный запрос."),
  imageEnabled: field.boolean("Некорректный запрос."),
  channelId: welcomeChannelField,
  goodbyeChannelId: welcomeChannelField,
  imageConfig: field.custom<WelcomeImageConfig>(value => ({ ok: true, value: parseImageConfig(value) })),
};

export function parseWelcomeInput(body: unknown): ParseResult<WelcomeDto> {
  const parsed = parseSchema(body, welcomeSchema, "Некорректный запрос.");
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if ((value.enabled && !value.channelId) || (value.goodbyeEnabled && !value.goodbyeChannelId)) {
    return { ok: false, error: "Для включённого события выберите канал." };
  }
  return {
    ok: true,
    value: {
      enabled: value.enabled,
      channelId: value.channelId,
      message: value.message,
      imageEnabled: value.imageEnabled,
      imageConfig: value.imageConfig,
      goodbyeEnabled: value.goodbyeEnabled,
      goodbyeChannelId: value.goodbyeChannelId,
      goodbyeMessage: value.goodbyeMessage,
      backgroundPath: null,
    },
  };
}

export function fromDto(dto: WelcomeInput): Omit<WelcomeDomain, "background_path"> {
  return {
    enabled: Number(dto.enabled),
    channel_id: dto.channelId,
    message: dto.message,
    image_enabled: Number(dto.imageEnabled),
    image_config_json: JSON.stringify(dto.imageConfig),
    goodbye_enabled: Number(dto.goodbyeEnabled),
    goodbye_channel_id: dto.goodbyeChannelId,
    goodbye_message: dto.goodbyeMessage,
  };
}
