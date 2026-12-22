import { isSnowflake } from "../lib/ids.ts";
import { parseStringArray, type ParseResult } from "../lib/json.ts";
import { tempConfigFromValue, type TempConfig, type TempPresetRow } from "../lib/tempchannels.ts";

export type TempChannelConfigDto = {
  categoryId: string | null;
  nameTemplate: string;
  userLimit: number;
  canRename: boolean;
  canManageAccess: boolean;
  canClose: boolean;
};

export type TempPresetDto = {
  id: number;
  name: string;
  triggerChannelIds: string[];
  config: TempChannelConfigDto;
};

export type TempchannelsDto = { presets: TempPresetDto[] };
type TempPresetInput = { name: string; triggerChannelIds: string[]; config: TempChannelConfigDto };
export type TempPutBody = { presets: TempPresetInput[] };

function configToDto(config: TempConfig): TempChannelConfigDto {
  return {
    categoryId: config.category_id,
    nameTemplate: config.name_template,
    userLimit: config.user_limit,
    canRename: Boolean(config.can_rename),
    canManageAccess: Boolean(config.can_manage_access),
    canClose: Boolean(config.can_close),
  };
}

export const defaultTempConfig: TempChannelConfigDto = configToDto(tempConfigFromValue({}));

export function parseTempchannelsInput(body: unknown): ParseResult<TempPutBody> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Некорректные данные." };
  const rawPresets = (body as { presets?: unknown }).presets;
  if (!Array.isArray(rawPresets) || rawPresets.length > 50) return { ok: false, error: "Некорректный список шаблонов." };
  const presets: TempPresetInput[] = [];
  for (const raw of rawPresets) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Некорректный шаблон." };
    const v = raw as Record<string, unknown>;
    const name = typeof v.name === "string" ? v.name.trim().slice(0, 100) : "";
    if (!name.length) return { ok: false, error: "Укажите название шаблона." };
    const rawTriggers = v.triggerChannelIds;
    if (!Array.isArray(rawTriggers) || rawTriggers.length > 50) return { ok: false, error: "Некорректный список каналов-триггеров." };
    if (!rawTriggers.every((id): id is string => typeof id === "string" && isSnowflake(id))) return { ok: false, error: "Некорректный канал-триггер." };
    const triggers = [...new Set(rawTriggers)];
    if (!triggers.length) return { ok: false, error: "Выберите хотя бы один канал-триггер." };
    presets.push({ name, triggerChannelIds: triggers, config: configToDto(tempConfigFromValue(v.config)) });
  }
  return { ok: true, value: { presets } };
}

export function toDto(row: Omit<TempPresetRow, "guild_id">): TempPresetDto {
  return {
    id: row.id,
    name: row.name,
    triggerChannelIds: parseStringArray(row.trigger_channel_ids_json),
    config: configToDto(tempConfigFromValue(row)),
  };
}
