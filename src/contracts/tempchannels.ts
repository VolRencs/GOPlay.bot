import { clampNumber } from "../lib/constants.ts";
import { isSnowflake } from "../lib/ids.ts";
import { parseFlag, parseStringArray, safeJson, type ParseResult } from "../lib/json.ts";
import { field, parseSchema } from "./fields.ts";

export type TempConfig = { category_id: string | null; name_template: string; user_limit: number; can_rename: number; can_manage_access: number; can_close: number };
export const DEFAULT_SETTINGS: TempConfig = { category_id: null, name_template: "🔊 {username}'s room", user_limit: 0, can_rename: 1, can_manage_access: 1, can_close: 1 };

export type TempPresetRow = { id: number; name: string; trigger_channel_ids_json: string; category_id: string | null; name_template: string; user_limit: number; can_rename: number; can_manage_access: number; can_close: number };

function clampUserLimit(value: unknown): number {
  return clampNumber(value, 0, 0, 99, "integer");
}

/** Normalizes the stored snake_case config (DB row, JSON snapshot or preset row). */
export function tempConfigFromValue(value: unknown): TempConfig {
  const config = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    category_id: typeof config.category_id === "string" && isSnowflake(config.category_id) ? config.category_id : null,
    name_template: typeof config.name_template === "string" && config.name_template.trim() ? config.name_template.trim().slice(0, 100) : DEFAULT_SETTINGS.name_template,
    user_limit: clampUserLimit(config.user_limit),
    can_rename: parseFlag(config.can_rename, true) ? 1 : 0,
    can_manage_access: parseFlag(config.can_manage_access, true) ? 1 : 0,
    can_close: parseFlag(config.can_close, true) ? 1 : 0,
  };
}

function tempConfigFromDto(value: unknown): TempConfig {
  const config = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return tempConfigFromValue({
    category_id: config.categoryId,
    name_template: config.nameTemplate,
    user_limit: config.userLimit,
    can_rename: config.canRename,
    can_manage_access: config.canManageAccess,
    can_close: config.canClose,
  });
}

export function tempConfigFromJson(raw: string | null | undefined): TempConfig | null {
  if (!raw) return null;
  const value = safeJson<unknown>(raw, null);
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) return null;
  return tempConfigFromValue(value);
}

type TempChannelConfigDto = {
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

export const defaultTempConfig: TempChannelConfigDto = configToDto(DEFAULT_SETTINGS);

const tempPresetSchema = {
  name: field.custom<string>(value => {
    const name = typeof value === "string" ? value.trim().slice(0, 100) : "";
    return name.length ? { ok: true, value: name } : { ok: false, error: "Укажите название шаблона." };
  }),
  triggerChannelIds: field.custom<string[]>(value => {
    if (!Array.isArray(value) || value.length > 50) return { ok: false, error: "Некорректный список каналов-триггеров." };
    if (!value.every(isSnowflake)) return { ok: false, error: "Некорректный канал-триггер." };
    const triggers = [...new Set(value)];
    if (!triggers.length) return { ok: false, error: "Выберите хотя бы один канал-триггер." };
    return { ok: true, value: triggers };
  }),
  config: field.custom<TempChannelConfigDto>(value => ({ ok: true, value: configToDto(tempConfigFromDto(value)) })),
};

const tempchannelsSchema = {
  presets: field.custom<unknown[]>(value => {
    if (!Array.isArray(value) || value.length > 50) return { ok: false, error: "Некорректный список шаблонов." };
    return { ok: true, value };
  }),
};

export function parseTempchannelsInput(body: unknown): ParseResult<TempPutBody> {
  const root = parseSchema(body, tempchannelsSchema, "Некорректные данные.");
  if (!root.ok) return root;
  const presets: TempPresetInput[] = [];
  const seenTriggers = new Set<string>();
  for (const raw of root.value.presets) {
    const parsed = parseSchema(raw, tempPresetSchema, "Некорректный шаблон.");
    if (!parsed.ok) return parsed;
    const preset = parsed.value;
    if (preset.triggerChannelIds.some(id => seenTriggers.has(id))) return { ok: false, error: "Канал-триггер уже используется в другом шаблоне." };
    for (const id of preset.triggerChannelIds) seenTriggers.add(id);
    presets.push(preset);
  }
  return { ok: true, value: { presets } };
}

export function toDto(row: TempPresetRow): TempPresetDto {
  return {
    id: row.id,
    name: row.name,
    triggerChannelIds: parseStringArray(row.trigger_channel_ids_json),
    config: configToDto(tempConfigFromValue(row)),
  };
}
