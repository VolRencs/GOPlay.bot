import { DEFAULT_NOTIFY_TEMPLATE } from "../lib/constants.ts";
import type { ParseResult } from "../lib/json.ts";
import { field, parseSchema } from "./fields.ts";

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

const autoroleSchema = {
  enabled: field.boolean("Некорректное значение enabled."),
  roleId: field.snowflakeOrNull("Некорректный ID роли.", true),
};

export function parseAutoroleInput(body: unknown): ParseResult<AutoroleDto> {
  return parseSchema(body, autoroleSchema, "Некорректное тело запроса.");
}

export type PanelOptionInput = { roleId: string; label: string; emoji: string; buttonColor: string };
export type SavedRolePanel = {
  id: number;
  channelId: string;
  messageId: string;
  title: string;
  style: RoleStyle;
  roleLimit: number;
  roleMode: RoleMode;
  notifyEnabled: boolean;
  notifyTemplate: string;
  options: { roleId: string; label: string | null; emoji: string | null; buttonColor: string }[];
};

export type RolePanelForm = {
  panelId?: number | undefined;
  sendingId: string;
  options: PanelOptionInput[];
  style: RoleStyle;
  limit: number;
  mode: RoleMode;
  notify: boolean;
  template: string;
};

export const defaultPanelOption = (): PanelOptionInput => ({ roleId: "", label: "", emoji: "", buttonColor: "primary" });

export const emptyRolePanelForm = (): RolePanelForm => ({
  sendingId: "",
  options: [defaultPanelOption()],
  style: "buttons",
  limit: 0,
  mode: "toggle",
  notify: true,
  template: DEFAULT_NOTIFY_TEMPLATE,
});

export function rolePanelFormFromSaved(
  panel: SavedRolePanel,
  sendings: readonly { id: number; channelId: string; messageId: string }[],
): RolePanelForm {
  const matched = sendings.find(sending => sending.channelId === panel.channelId && sending.messageId === panel.messageId);
  const options = panel.options.length
    ? panel.options.map(option => ({ roleId: option.roleId, label: option.label ?? "", emoji: option.emoji ?? "", buttonColor: option.buttonColor }))
    : [defaultPanelOption()];
  return {
    panelId: panel.id,
    sendingId: matched ? String(matched.id) : "",
    options,
    style: panel.style,
    limit: panel.roleLimit,
    mode: panel.roleMode,
    notify: panel.notifyEnabled,
    template: panel.notifyTemplate,
  };
}

export function groupRolePanels(rows: readonly RolePanelRowDto[]): SavedRolePanel[] {
  const panels = new Map<number, SavedRolePanel>();
  for (const row of rows) {
    const panel = panels.get(row.id) ?? (() => {
      const created: SavedRolePanel = {
        id: row.id,
        channelId: row.channelId ?? "",
        messageId: row.messageId ?? "",
        title: row.title ?? "",
        style: row.style === "reaction" || row.style === "select" ? row.style : "buttons",
        roleLimit: row.roleLimit,
        roleMode: ROLE_MODES.includes(row.roleMode as RoleMode) ? row.roleMode as RoleMode : "toggle",
        notifyEnabled: row.notifyEnabled,
        notifyTemplate: row.notifyTemplate ?? "",
        options: [],
      };
      panels.set(row.id, created);
      return created;
    })();
    if (row.roleId) panel.options.push({ roleId: row.roleId, label: row.label ?? null, emoji: row.emoji ?? null, buttonColor: row.buttonColor ?? "primary" });
  }
  return [...panels.values()];
}


/** Restores a role panel form draft from sessionStorage, tolerating stale or malformed values. */
export function rolePanelFormFromDraft(saved: Record<string, unknown>): RolePanelForm | null {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
  const raw = saved as Record<string, unknown>;
  const style = ROLE_STYLES.includes(raw.style as RoleStyle) ? raw.style as RoleStyle : "buttons";
  const mode = ROLE_MODES.includes(raw.mode as RoleMode) ? raw.mode as RoleMode : "toggle";
  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  const options = rawOptions.flatMap(entry => {
    if (!entry || typeof entry !== "object") return [];
    const option = entry as Record<string, unknown>;
    if (typeof option.roleId !== "string" || !option.roleId) return [];
    return [{
      roleId: option.roleId,
      label: typeof option.label === "string" ? option.label : "",
      emoji: typeof option.emoji === "string" ? option.emoji : "",
      buttonColor: typeof option.buttonColor === "string" ? option.buttonColor : "primary",
    }];
  });
  const limit = typeof raw.limit === "number" && Number.isFinite(raw.limit) ? Math.max(0, Math.round(raw.limit)) : 0;
  return {
    ...(typeof raw.panelId === "number" && Number.isInteger(raw.panelId) && raw.panelId > 0 ? { panelId: raw.panelId } : {}),
    sendingId: typeof raw.sendingId === "string" ? raw.sendingId : "",
    options: options.length ? options : [defaultPanelOption()],
    style,
    limit,
    mode,
    notify: raw.notify !== false,
    template: typeof raw.template === "string" ? raw.template : DEFAULT_NOTIFY_TEMPLATE,
  };
}
