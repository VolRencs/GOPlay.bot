import type { ButtonStyleName } from "../../lib/constants.ts";
import type { Channel } from "../../contracts/dashboard.ts";
import type { EmbedField } from "../../contracts/embeds.ts";
import type { RoleMode, RoleStyle } from "../../contracts/roles.ts";

export {
  BRAND_ACCENT as DEFAULT_ACCENT,
  COLOR_PRESETS,
  colorNumberToHex,
  hexToColorNumber,
} from "../../lib/colors.ts";

export type {
  Channel,
  ChannelKind,
  ResourcesGet,
  Role,
  ServerEmoji,
  StatsGet,
} from "../../contracts/dashboard.ts";
export type { EmbedDto, EmbedField, EmbedPayload, EmbedSendingDto, EmbedsGetDto } from "../../contracts/embeds.ts";
export type { RolePanelRowDto } from "../../contracts/roles.ts";

export type PanelNotify = (message: string, tone?: "ok" | "warn") => void;
export type PanelOptionInput = { roleId: string; label: string; emoji: string; buttonColor: string };
export type EmbedFieldsValue = { title: string; description: string; footer: string; fields: EmbedField[] };
export type PanelFail = (message: string) => void;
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

const buttonColorOptions: Record<ButtonStyleName, string> = { primary: "Синяя", secondary: "Серая", success: "Зелёная", danger: "Красная" };
export const buttonColorOptionsList: { value: ButtonStyleName; label: string }[] = (Object.keys(buttonColorOptions) as ButtonStyleName[]).map(value => ({ value, label: buttonColorOptions[value] }));

export function channelOptions(channels: Channel[], emptyLabel: string) {
  return [{ value: "", label: emptyLabel }, ...channels.map(c => ({ value: c.id, label: `# ${c.name}` }))];
}
