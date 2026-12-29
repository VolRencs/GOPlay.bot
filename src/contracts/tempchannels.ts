import { clampNumber } from "../lib/constants.ts";
import { isSnowflake } from "../lib/ids.ts";
import { parseFlag, parseStringArray, safeJson, type ParseResult } from "../lib/json.ts";

export type TempConfig = { category_id: string | null; name_template: string; user_limit: number; can_rename: number; can_manage_access: number; can_close: number };
export const DEFAULT_SETTINGS: TempConfig = { category_id: null, name_template: "🔊 {username}'s room", user_limit: 0, can_rename: 1, can_manage_access: 1, can_close: 1 };

export type TempPresetRow = { id: number; name: string; trigger_channel_ids_json: string; category_id: string | null; name_template: string; user_limit: number; can_rename: number; can_manage_access: number; can_close: number };

function clampUserLimit(value: unknown): number {
  return clampNumber(value, 0, 0, 99, "integer");
}

/** Normalizes either snake_case (DB/snapshot) or camelCase (DTO) temp-channel config. */
export function tempConfigFromValue(value: unknown): TempConfig {
  const config = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const category = config.category_id ?? config.categoryId;
  const template = config.name_template ?? config.nameTemplate;
  const limit = config.user_limit ?? config.userLimit;
  const rename = config.can_rename ?? config.canRename;
  const access = config.can_manage_access ?? config.canManageAccess;
  const close = config.can_close ?? config.canClose;
  return {
    category_id: typeof category === "string" && isSnowflake(category) ? category : null,
    name_template: typeof template === "string" && template.trim() ? template.trim().slice(0, 100) : DEFAULT_SETTINGS.name_template,
    user_limit: clampUserLimit(limit),
    can_rename: parseFlag(rename, true) ? 1 : 0,
    can_manage_access: parseFlag(access, true) ? 1 : 0,
    can_close: parseFlag(close, true) ? 1 : 0,
  };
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

export const defaultTempConfig: TempChannelConfigDto = configToDto(tempConfigFromValue({}));

export function parseTempchannelsInput(body: unknown): ParseResult<TempPutBody> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Некорректные данные." };
  const rawPresets = (body as { presets?: unknown }).presets;
  if (!Array.isArray(rawPresets) || rawPresets.length > 50) return { ok: false, error: "Некорректный список шаблонов." };
  const presets: TempPresetInput[] = [];
  const seenTriggers = new Set<string>();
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
    if (triggers.some(id => seenTriggers.has(id))) return { ok: false, error: "Канал-триггер уже используется в другом шаблоне." };
    for (const id of triggers) seenTriggers.add(id);
    presets.push({ name, triggerChannelIds: triggers, config: configToDto(tempConfigFromValue(v.config)) });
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
