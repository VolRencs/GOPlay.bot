import { isSnowflake } from "../lib/ids.ts";
import { jsonError, parseFlag, parseStringArray, type ParseResult } from "../lib/json.ts";
import { clampUserLimit, DEFAULT_SETTINGS, type TempPresetRow } from "../lib/tempchannels.ts";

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

export const defaultTempConfig: TempChannelConfigDto = {
  categoryId: DEFAULT_SETTINGS.category_id,
  nameTemplate: DEFAULT_SETTINGS.name_template,
  userLimit: DEFAULT_SETTINGS.user_limit,
  canRename: Boolean(DEFAULT_SETTINGS.can_rename),
  canManageAccess: Boolean(DEFAULT_SETTINGS.can_manage_access),
  canClose: Boolean(DEFAULT_SETTINGS.can_close),
};

function parseConfig(value: unknown): TempChannelConfigDto {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const nameTemplate = typeof v.nameTemplate === "string" && v.nameTemplate.trim().length ? v.nameTemplate.trim().slice(0, 100) : defaultTempConfig.nameTemplate;
  return {
    categoryId: typeof v.categoryId === "string" && isSnowflake(v.categoryId) ? v.categoryId : null,
    nameTemplate,
    userLimit: clampUserLimit(v.userLimit),
    canRename: parseFlag(v.canRename, true),
    canManageAccess: parseFlag(v.canManageAccess, true),
    canClose: parseFlag(v.canClose, true),
  };
}

export function parseTempchannelsInput(body: unknown): ParseResult<TempPutBody> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, response: jsonError("Некорректные данные.") };
  const rawPresets = (body as { presets?: unknown }).presets;
  if (!Array.isArray(rawPresets) || rawPresets.length > 50) return { ok: false, response: jsonError("Некорректный список шаблонов.") };
  const presets: TempPresetInput[] = [];
  for (const raw of rawPresets) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, response: jsonError("Некорректный шаблон.") };
    const v = raw as Record<string, unknown>;
    const name = typeof v.name === "string" ? v.name.trim().slice(0, 100) : "";
    if (!name.length) return { ok: false, response: jsonError("Укажите название шаблона.") };
    const triggers = Array.isArray(v.triggerChannelIds) ? v.triggerChannelIds.filter((id): id is string => typeof id === "string" && isSnowflake(id)).slice(0, 50) : [];
    if (!triggers.length) return { ok: false, response: jsonError("Выберите хотя бы один канал-триггер.") };
    presets.push({ name, triggerChannelIds: triggers, config: parseConfig(v.config) });
  }
  return { ok: true, value: { presets } };
}

export function toDto(row: Omit<TempPresetRow, "guild_id" | "updated_at">): TempPresetDto {
  return {
    id: row.id,
    name: row.name,
    triggerChannelIds: parseStringArray(row.trigger_channel_ids_json),
    config: {
      categoryId: row.category_id,
      nameTemplate: row.name_template,
      userLimit: row.user_limit,
      canRename: Boolean(row.can_rename),
      canManageAccess: Boolean(row.can_manage_access),
      canClose: Boolean(row.can_close),
    },
  };
}
