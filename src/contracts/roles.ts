import { isSnowflakeOrNull } from "../lib/ids.ts";
import { jsonError, type ParseResult } from "../lib/json.ts";

export const ROLE_STYLES = ["buttons", "select", "reaction"] as const;
export type RoleStyle = (typeof ROLE_STYLES)[number];
export const ROLE_MODES = ["toggle", "add", "remove"] as const;
export type RoleMode = (typeof ROLE_MODES)[number];

export type RolePanelRowDto = {
  id: number;
  channelId: string | null;
  messageId: string | null;
  title: string | null;
  style: string;
  roleLimit: number;
  roleMode: string;
  notifyEnabled: boolean;
  notifyTemplate: string | null;
  roleId: string | null;
  label: string | null;
  emoji: string | null;
  buttonColor: string | null;
};

type RolePanelOptionInput = {
  roleId: string;
  label?: string;
  emoji?: string;
  buttonColor?: string;
};

export type RolePanelInput = {
  panelId?: number;
  embedId: number;
  channelId?: string;
  messageId?: string;
  style?: RoleStyle;
  roleLimit?: number;
  roleMode?: RoleMode;
  notifyEnabled?: boolean;
  notifyTemplate?: string;
  options?: RolePanelOptionInput[];
};

export type RolePanelRowSource = {
  id: number;
  channel_id: string | null;
  message_id: string | null;
  title: string | null;
  style: string;
  role_limit: number;
  role_mode: string;
  notify_enabled: number;
  notify_template: string | null;
  role_id: string | null;
  label: string | null;
  emoji: string | null;
  button_color: string | null;
};

export function toDto(row: RolePanelRowSource): RolePanelRowDto {
  return {
    id: row.id,
    channelId: row.channel_id,
    messageId: row.message_id,
    title: row.title,
    style: row.style,
    roleLimit: row.role_limit,
    roleMode: row.role_mode,
    notifyEnabled: Boolean(row.notify_enabled),
    notifyTemplate: row.notify_template,
    roleId: row.role_id,
    label: row.label,
    emoji: row.emoji,
    buttonColor: row.button_color,
  };
}

export type AutoroleDto = {
  enabled: boolean;
  roleId: string | null;
};

export type AutoroleDomain = {
  enabled: number;
  role_id: string | null;
};

export function toAutoroleDto(domain: AutoroleDomain): AutoroleDto {
  return { enabled: Boolean(domain.enabled), roleId: domain.role_id };
}

export function fromAutoroleDto(dto: AutoroleDto): AutoroleDomain {
  return { enabled: Number(dto.enabled), role_id: dto.roleId };
}

export function parseAutoroleInput(body: unknown): ParseResult<AutoroleDto> {
  const value = body as Partial<AutoroleDto> | null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, response: jsonError("Некорректное тело запроса.") };
  if (typeof value.enabled !== "boolean") return { ok: false, response: jsonError("Некорректное значение enabled.") };
  const roleId = value.roleId ?? null;
  if (!isSnowflakeOrNull(roleId)) return { ok: false, response: jsonError("Некорректный ID роли.") };
  return { ok: true, value: { enabled: value.enabled, roleId } };
}
