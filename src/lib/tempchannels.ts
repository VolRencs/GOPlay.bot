import { clampNumber } from "./constants.ts";
import { isSnowflake } from "./ids.ts";
import { parseFlag, safeJson } from "./json.ts";

export type TempConfig = { category_id: string | null; name_template: string; user_limit: number; can_rename: number; can_manage_access: number; can_close: number };
export const DEFAULT_SETTINGS: TempConfig = { category_id: null, name_template: "🔊 {username}'s room", user_limit: 0, can_rename: 1, can_manage_access: 1, can_close: 1 };

export type TempPresetRow = { id: number; guild_id: string; name: string; trigger_channel_ids_json: string; category_id: string | null; name_template: string; user_limit: number; can_rename: number; can_manage_access: number; can_close: number };

export function clampUserLimit(value: unknown): number {
  return clampNumber(value, 0, 0, 99, "integer");
}

export function tempConfigFromJson(raw: string | null | undefined): TempConfig | null {
  if (!raw) return null;
  const value = safeJson<unknown>(raw, null);
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const config = value as Record<string, unknown>;
  if (!Object.keys(config).length) return null;
  return {
    category_id: typeof config.category_id === "string" && isSnowflake(config.category_id) ? config.category_id : null,
    name_template: typeof config.name_template === "string" && config.name_template.trim() ? config.name_template.slice(0, 100) : DEFAULT_SETTINGS.name_template,
    user_limit: clampUserLimit(config.user_limit),
    can_rename: parseFlag(config.can_rename, true) ? 1 : 0,
    can_manage_access: parseFlag(config.can_manage_access, true) ? 1 : 0,
    can_close: parseFlag(config.can_close, true) ? 1 : 0,
  };
}