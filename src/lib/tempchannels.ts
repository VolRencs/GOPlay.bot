import { clampNumber } from "./constants.ts";
import { isSnowflake } from "./ids.ts";
import { parseFlag, safeJson } from "./json.ts";

export type TempConfig = { category_id: string | null; name_template: string; user_limit: number; can_rename: number; can_manage_access: number; can_close: number };
export const DEFAULT_SETTINGS: TempConfig = { category_id: null, name_template: "🔊 {username}'s room", user_limit: 0, can_rename: 1, can_manage_access: 1, can_close: 1 };

export type TempPresetRow = { id: number; guild_id: string; name: string; trigger_channel_ids_json: string; category_id: string | null; name_template: string; user_limit: number; can_rename: number; can_manage_access: number; can_close: number };

export function clampUserLimit(value: unknown): number {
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