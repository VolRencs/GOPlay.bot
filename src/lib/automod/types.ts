import type { Bi } from "../i18n.ts";

export type Engine = "discord" | "bot";
export type Punishment = "none" | "warn" | "timeout" | "kick" | "ban";
export type SyncState = "pending" | "synced" | "error";
export type Preset = "profanity" | "sexual" | "slurs";
export type LinkMode = "block_all" | "allowlist" | "blocklist";
export type MediaMode = "any" | "image" | "video";
export type FloodScope = "channel" | "guild";
export type WindowEntry = { id: string; channelId: string; at: number; text: string; amount: number };
export type DetectionData = { burst?: WindowEntry[] };

export type NativeConfigs = {
  presets: { presets: Preset[]; allowList: string[] };
  keywords: { keywords: string[]; regex: string[]; allowList: string[] };
  spam: Record<string, never>;
  mentions: { limit: number; raidProtection: boolean };
  profiles: { keywords: string[]; allowList: string[] };
};
export type BotConfigs = {
  flood: { messages: number; duplicates: number; windowSeconds: number; scope: FloodScope; fuzzy: boolean };
  caps: { minLetters: number; percent: number };
  emoji: { maxPerMessage: number; maxInWindow: number; windowSeconds: number };
  links: { blockLinks: boolean; mode: LinkMode; domains: string[]; blockInvites: boolean; allowInviteCodes: string[]; channels: string[] };
  channelPolicy: { linkOnly: string[]; mediaOnly: string[]; media: MediaMode };
  attachments: { extensions: string[]; mimeTypes: string[] };
};
export type ConfigByKind = NativeConfigs & BotConfigs;
export type RuleKind = keyof ConfigByKind;
export type RuleConfig = ConfigByKind[RuleKind];
type EngineOf<K extends RuleKind> = K extends keyof NativeConfigs ? "discord" : "bot";

type RuleOf<K extends RuleKind> = {
  engine: EngineOf<K>;
  kind: K;
  enabled: boolean;
  config: ConfigByKind[K];
  punishment: Punishment;
  timeoutSeconds: number;
  escalation: boolean;
  externalId: string | null;
  syncState: SyncState;
  syncError: string | null;
  updatedAt: number;
};
export type Rule = { [K in RuleKind]: RuleOf<K> }[RuleKind];

export type AutomodSettings = {
  exemptRoleIds: string[];
  exemptChannelIds: string[];
  trapChannelId: string | null;
  alertChannelId: string | null;
};

export type RuleInput = {
  kind: RuleKind;
  engine: Engine;
  enabled: boolean;
  config: RuleConfig;
  punishment: Punishment;
  timeoutSeconds: number;
  escalation: boolean;
};

export type AutomodEvent = {
  engine: Engine;
  ruleKind: string;
  userId: string;
  action: string;
  createdAt: number;
};
export type AutomodGet = { settings: AutomodSettings; rules: Rule[] };

export type FieldSpec =
  | { type: "int"; key: string; label: Bi; min: number; max: number; default: number; suffix?: string; showWhen?: (config: Record<string, unknown>) => boolean }
  | { type: "toggle"; key: string; label: Bi; default: boolean; showWhen?: (config: Record<string, unknown>) => boolean }
  | { type: "enum"; key: string; label: Bi; values: readonly string[]; labels: Record<string, Bi>; default: string; showWhen?: (config: Record<string, unknown>) => boolean }
  | { type: "textList"; key: string; label: Bi; default: string[]; maxItems: number; maxLength: number; normalize?: "domain" | "lower" | "extension" | "mime"; placeholder?: string; showWhen?: (config: Record<string, unknown>) => boolean }
  | { type: "channelList"; key: string; label: Bi; default: string[]; maxItems: number; showWhen?: (config: Record<string, unknown>) => boolean }
  | { type: "presetList"; key: string; label: Bi; default: Preset[]; showWhen?: (config: Record<string, unknown>) => boolean };

export type AttachmentFeature = { name: string; extension: string; contentType: string | null };
export type MessageFeatures = {
  channelId: string;
  canonical: string;
  hosts: string[];
  invites: string[];
  inviteHosts: string[];
  emojiCount: number;
  attachments: AttachmentFeature[];
  mediaTypes: Set<"image" | "video">;
  hasMedia: boolean;
  hasLink: boolean;
  caps: { letters: number; percent: number };
};

export type RuleDefinition = {
  kind: RuleKind;
  engine: Engine;
  title: Bi;
  fields: readonly FieldSpec[];
  defaults: RuleConfig;
  defaultPunishment: Punishment;
  evaluate?: (config: RuleConfig, features: MessageFeatures) => DetectionData | null;
  validate?: (config: RuleConfig) => string | null;
};
