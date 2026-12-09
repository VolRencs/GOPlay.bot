import { MAX_TIMEOUT_SECONDS, DEFAULT_TIMEOUT_SECONDS } from "../constants.ts";
import type { Locale } from "../i18n/core.ts";
import type { Bi } from "../i18n/core.ts";
import { isSnowflake, isSnowflakeOrNull } from "../ids.ts";
import { channelRef } from "../format.ts";
import { matchDomain, similarity, type MessageFeatures } from "./text.ts";

export type Engine = "discord" | "bot";
export type Punishment = "none" | "warn" | "timeout" | "kick" | "ban";
export type SyncState = "pending" | "synced" | "error";
export type Preset = "profanity" | "sexual" | "slurs";
export type LinkMode = "block_all" | "allowlist" | "blocklist";
export type MediaMode = "any" | "image" | "video";
export type FloodScope = "channel" | "guild";
export type NativeTriggerKind = "keyword" | "preset" | "spam" | "mentions" | "profile";
export type WindowEntry = { id: string; channelId: string; at: number; text: string; amount: number };
export type DetectionData = { evidence: string; burst?: WindowEntry[] };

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
  links: { mode: LinkMode; domains: string[]; blockInvites: boolean; allowInviteCodes: string[]; channels: string[] };
  channelPolicy: { linkOnly: string[]; mediaOnly: string[]; media: MediaMode };
  attachments: { extensions: string[]; mimeTypes: string[] };
};
export type ConfigByKind = NativeConfigs & BotConfigs;
export type RuleKind = keyof ConfigByKind;
export type RuleConfig = ConfigByKind[RuleKind];
export type EngineOf<K extends RuleKind> = K extends keyof NativeConfigs ? "discord" : "bot";

export type RuleOf<K extends RuleKind> = {
  id: number | null;
  guildId: string;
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
  enabled: boolean;
  exemptRoleIds: string[];
  exemptChannelIds: string[];
  trapChannelId: string | null;
  alertChannelId: string | null;
  exemptModerators: boolean;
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
  id: number;
  engine: Engine;
  ruleKind: string;
  userId: string;
  channelId: string | null;
  messageId: string | null;
  action: string;
  matchedKeyword: string | null;
  detail: string | null;
  createdAt: number;
};
export type AutomodGet = { settings: AutomodSettings; rules: Rule[]; events: AutomodEvent[] };

export const PUNISHMENTS: readonly Punishment[] = ["none", "warn", "timeout", "kick", "ban"];
export const PRESETS: readonly Preset[] = ["profanity", "sexual", "slurs"];
export const PUNISHMENT_LABELS: Record<Punishment, Bi> = {
  none: { ru: "Только удалить / заблокировать", en: "Delete / block only" },
  warn: { ru: "Предупреждение", en: "Warning" },
  timeout: { ru: "Тайм-аут", en: "Timeout" },
  kick: { ru: "Кик", en: "Kick" },
  ban: { ru: "Бан", en: "Ban" },
};
export const PRESET_LABELS: Record<Preset, Bi> = {
  profanity: { ru: "Мат", en: "Profanity" },
  sexual: { ru: "Сексуальный контент", en: "Sexual content" },
  slurs: { ru: "Оскорбления и слэры", en: "Insults and slurs" },
};
export const LINK_MODE_LABELS: Record<LinkMode, Bi> = {
  block_all: { ru: "Блокировать все ссылки", en: "Block all links" },
  allowlist: { ru: "Разрешать только домены из списка", en: "Allow only listed domains" },
  blocklist: { ru: "Блокировать домены из списка", en: "Block listed domains" },
};
export const MEDIA_LABELS: Record<MediaMode, Bi> = {
  any: { ru: "Фото и видео", en: "Images and videos" },
  image: { ru: "Только фото", en: "Images only" },
  video: { ru: "Только видео", en: "Videos only" },
};
export const SCOPE_LABELS: Record<FloodScope, Bi> = {
  channel: { ru: "В одном канале", en: "Per channel" },
  guild: { ru: "На всём сервере", en: "Server-wide" },
};

export type FieldSpec =
  | { type: "int"; key: string; label: Bi; min: number; max: number; default: number; suffix?: string }
  | { type: "toggle"; key: string; label: Bi; default: boolean }
  | { type: "enum"; key: string; label: Bi; values: readonly string[]; labels: Record<string, Bi>; default: string }
  | { type: "textList"; key: string; label: Bi; default: string[]; maxItems: number; maxLength: number; normalize?: "domain" | "lower" | "extension" | "mime"; placeholder?: string; hint?: Bi }
  | { type: "channelList"; key: string; label: Bi; default: string[]; maxItems: number; hint?: Bi }
  | { type: "presetList"; key: string; label: Bi; default: Preset[] };

export type RuleDefinition = {
  kind: RuleKind;
  engine: Engine;
  order: number;
  title: Bi;
  description: Bi;
  fields: readonly FieldSpec[];
  defaults: RuleConfig;
  defaultPunishment: Punishment;
  supportsTimeout: boolean;
  supportsEscalation: boolean;
  nativeTrigger?: NativeTriggerKind;
  evaluate?: (config: RuleConfig, features: MessageFeatures) => DetectionData | null;
  validate?: (config: RuleConfig) => string | null;
};

const int = (key: string, label: Bi, min: number, max: number, value: number, suffix?: string): FieldSpec => ({ type: "int", key, label, min, max, default: value, ...(suffix ? { suffix } : {}) });
const toggle = (key: string, label: Bi, value: boolean): FieldSpec => ({ type: "toggle", key, label, default: value });
const textList = (key: string, label: Bi, value: string[], maxItems: number, maxLength: number, extra: Pick<Extract<FieldSpec, { type: "textList" }>, "normalize" | "placeholder" | "hint"> = {}): FieldSpec => ({ type: "textList", key, label, default: value, maxItems, maxLength, ...extra });
const channelList = (key: string, label: Bi, value: string[], maxItems: number, hint?: Bi): FieldSpec => ({ type: "channelList", key, label, default: value, maxItems, ...(hint ? { hint } : {}) });
const presetList = (key: string, label: Bi, value: Preset[]): FieldSpec => ({ type: "presetList", key, label, default: value });

const evaluateCaps: RuleDefinition["evaluate"] = (config, features) => {
  const c = config as BotConfigs["caps"];
  if (features.caps.letters < c.minLetters) return null;
  if (features.caps.percent < c.percent) return null;
  return { evidence: `Заглавные: ${features.caps.percent}%` };
};

const evaluateLinks: RuleDefinition["evaluate"] = (config, features) => {
  const c = config as BotConfigs["links"];
  if (c.channels.length && !c.channels.includes(features.channelId)) return null;
  if (c.blockInvites) {
    const blocked = features.invites.find(code => !c.allowInviteCodes.includes(code));
    if (blocked) return { evidence: `Инвайт: ${blocked}` };
  }
  const linkHosts = features.hosts.filter(host => !features.inviteHosts.includes(host));
  if (!linkHosts.length) return null;
  const matched = linkHosts.find(host =>
    c.mode === "block_all"
      ? true
      : c.mode === "allowlist"
        ? !c.domains.some(domain => matchDomain(host, domain))
        : c.domains.some(domain => matchDomain(host, domain)),
  );
  return matched ? { evidence: `Ссылка: ${matched}` } : null;
};

const evaluateChannelPolicy: RuleDefinition["evaluate"] = (config, features) => {
  const c = config as BotConfigs["channelPolicy"];
  if (c.linkOnly.includes(features.channelId) && !features.hasLink) return { evidence: "В канале разрешены только ссылки" };
  if (c.mediaOnly.includes(features.channelId)) {
    const allowed = c.media === "any" ? features.hasMedia : features.mediaTypes.has(c.media);
    if (!allowed) return { evidence: `В канале разрешено только медиа: ${MEDIA_LABELS[c.media].ru}` };
  }
  return null;
};

const evaluateAttachments: RuleDefinition["evaluate"] = (config, features) => {
  const c = config as BotConfigs["attachments"];
  const match = features.attachments.find(attachment => c.extensions.includes(attachment.extension) || (attachment.contentType !== null && c.mimeTypes.includes(attachment.contentType.toLowerCase())));
  return match ? { evidence: `Вложение: ${match.name}` } : null;
};

export const RULES: Record<RuleKind, RuleDefinition> = {
  presets: {
    kind: "presets", engine: "discord", order: 10,
    title: { ru: "Готовые списки Discord", en: "Discord preset lists" },
    description: { ru: "Мат, оскорбления и сексуальный контент по встроенным спискам Discord.", en: "Profanity, insults and sexual content from Discord's built-in lists." },
    fields: [
      presetList("presets", { ru: "Списки", en: "Lists" }, ["profanity", "sexual", "slurs"]),
      textList("allowList", { ru: "Разрешённые слова", en: "Allowed words" }, [], 1000, 60, { hint: { ru: "Слова, которые не должны блокироваться.", en: "Words that should not be blocked." } }),
    ],
    defaults: { presets: ["profanity", "sexual", "slurs"], allowList: [] },
    defaultPunishment: "warn",
    supportsTimeout: true,
    supportsEscalation: true,
    nativeTrigger: "preset",
    validate: config => (config as NativeConfigs["presets"]).presets.length ? null : "Выберите хотя бы один готовый список.",
  },
  keywords: {
    kind: "keywords", engine: "discord", order: 11,
    title: { ru: "Свои слова и regex", en: "Custom words and regex" },
    description: { ru: "Свои ключевые слова, фразы и регулярные выражения. Работает для любого языка.", en: "Custom keywords, phrases and regular expressions. Works for any language." },
    fields: [
      textList("keywords", { ru: "Ключевые слова", en: "Keywords" }, [], 1000, 60, { placeholder: "например: *мат*", hint: { ru: "По одному слову или фразе в строке. Поддерживаются * в начале и конце.", en: "One word or phrase per line. Supports * at the start and end." } }),
      textList("regex", { ru: "Regex-паттерны", en: "Regex patterns" }, [], 10, 260, { hint: { ru: "До 10 паттернов, Rust-синтаксис Discord. Ошибки покажет синхронизация.", en: "Up to 10 patterns, Discord's Rust syntax. Sync will report errors." } }),
      textList("allowList", { ru: "Разрешённые слова", en: "Allowed words" }, [], 100, 60),
    ],
    defaults: { keywords: [], regex: [], allowList: [] },
    defaultPunishment: "warn",
    supportsTimeout: true,
    supportsEscalation: true,
    nativeTrigger: "keyword",
    validate: config => {
      const c = config as NativeConfigs["keywords"];
      return c.keywords.length || c.regex.length ? null : "Добавьте хотя бы одно слово или regex-паттерн.";
    },
  },
  spam: {
    kind: "spam", engine: "discord", order: 12,
    title: { ru: "Спам-контент Discord", en: "Discord spam content" },
    description: { ru: "ML-фильтр Discord против рекламы, скама и спама. Лучше всего работает на английском.", en: "Discord's ML filter for ads, scams and spam. Works best in English." },
    fields: [],
    defaults: {},
    defaultPunishment: "none",
    supportsTimeout: true,
    supportsEscalation: true,
    nativeTrigger: "spam",
  },
  mentions: {
    kind: "mentions", engine: "discord", order: 13,
    title: { ru: "Массовые упоминания", en: "Mass mentions" },
    description: { ru: "Лимит упоминаний и защита от mention-рейдов на стороне Discord.", en: "Mention limit and mention-raid protection on Discord's side." },
    fields: [int("limit", { ru: "Лимит упоминаний", en: "Mention limit" }, 1, 50, 5), toggle("raidProtection", { ru: "Защита от mention-рейдов", en: "Mention raid protection" }, true)],
    defaults: { limit: 5, raidProtection: true },
    defaultPunishment: "timeout",
    supportsTimeout: true,
    supportsEscalation: true,
    nativeTrigger: "mentions",
  },
  profiles: {
    kind: "profiles", engine: "discord", order: 14,
    title: { ru: "Профиль участника", en: "Member profile" },
    description: { ru: "Слова в нике и описании профиля. Discord блокирует взаимодействие до исправления.", en: "Words in nicknames and profile descriptions. Discord blocks interaction until fixed." },
    fields: [
      textList("keywords", { ru: "Ключевые слова", en: "Keywords" }, [], 1000, 60, { hint: { ru: "Слова, запрещённые в имени и описании профиля.", en: "Words forbidden in names and profile descriptions." } }),
      textList("allowList", { ru: "Разрешённые слова", en: "Allowed words" }, [], 100, 60),
    ],
    defaults: { keywords: [], allowList: [] },
    defaultPunishment: "none",
    supportsTimeout: true,
    supportsEscalation: true,
    nativeTrigger: "profile",
    validate: config => (config as NativeConfigs["profiles"]).keywords.length ? null : "Добавьте хотя бы одно слово для профиля.",
  },
  flood: {
    kind: "flood", engine: "bot", order: 20,
    title: { ru: "Флуд и дубликаты", en: "Flood and duplicates" },
    description: { ru: "Частота сообщений и повторяющийся текст за короткое время.", en: "Message rate and repeated text in a short period." },
    fields: [
      int("messages", { ru: "Сообщений в окне", en: "Messages in window" }, 2, 100, 5),
      int("duplicates", { ru: "Повторов", en: "Repeats" }, 2, 50, 3),
      int("windowSeconds", { ru: "Окно, сек", en: "Window, sec" }, 1, 3600, 10),
      { type: "enum", key: "scope", label: { ru: "Область проверки", en: "Scope" }, values: ["channel", "guild"], labels: SCOPE_LABELS, default: "channel" },
      toggle("fuzzy", { ru: "Ловить похожие сообщения", en: "Catch similar messages" }, true),
    ],
    defaults: { messages: 5, duplicates: 3, windowSeconds: 10, scope: "channel", fuzzy: true },
    defaultPunishment: "warn",
    supportsTimeout: true,
    supportsEscalation: true,
  },
  caps: {
    kind: "caps", engine: "bot", order: 21,
    title: { ru: "Caps Lock", en: "Caps Lock" },
    description: { ru: "Слишком много заглавных букв в сообщении.", en: "Too many capital letters in a message." },
    fields: [int("minLetters", { ru: "Минимум букв", en: "Minimum letters" }, 1, 1000, 10), int("percent", { ru: "Заглавных, %", en: "Uppercase, %" }, 1, 100, 70, "%")],
    defaults: { minLetters: 10, percent: 70 },
    defaultPunishment: "warn",
    supportsTimeout: true,
    supportsEscalation: true,
    evaluate: evaluateCaps,
  },
  emoji: {
    kind: "emoji", engine: "bot", order: 22,
    title: { ru: "Эмодзи-спам", en: "Emoji spam" },
    description: { ru: "Слишком много эмодзи в сообщении или за короткое время.", en: "Too many emojis in a message or over a short period." },
    fields: [int("maxPerMessage", { ru: "Эмодзи в сообщении", en: "Emojis per message" }, 1, 100, 8), int("maxInWindow", { ru: "Эмодзи в окне", en: "Emojis in window" }, 1, 1000, 20), int("windowSeconds", { ru: "Окно, сек", en: "Window, sec" }, 1, 3600, 10)],
    defaults: { maxPerMessage: 8, maxInWindow: 20, windowSeconds: 10 },
    defaultPunishment: "warn",
    supportsTimeout: true,
    supportsEscalation: true,
  },
  links: {
    kind: "links", engine: "bot", order: 23,
    title: { ru: "Ссылки и инвайты", en: "Links and invites" },
    description: { ru: "Домены, поддомены и Discord-инвайты.", en: "Domains, subdomains and Discord invites." },
    fields: [
      { type: "enum", key: "mode", label: { ru: "Режим ссылок", en: "Link mode" }, values: ["block_all", "allowlist", "blocklist"], labels: LINK_MODE_LABELS, default: "block_all" },
      textList("domains", { ru: "Домены", en: "Domains" }, [], 1000, 253, { normalize: "domain", placeholder: "example.com", hint: { ru: "Без протокола. Поддомены учитываются автоматически.", en: "No protocol. Subdomains are matched automatically." } }),
      toggle("blockInvites", { ru: "Блокировать Discord-инвайты", en: "Block Discord invites" }, true),
      textList("allowInviteCodes", { ru: "Разрешённые коды инвайтов", en: "Allowed invite codes" }, [], 100, 32, { normalize: "lower" }),
      channelList("channels", { ru: "Каналы, где действует правило", en: "Channels where the rule applies" }, [], 50, { ru: "Пусто — все каналы.", en: "Empty — all channels." }),
    ],
    defaults: { mode: "block_all", domains: [], blockInvites: true, allowInviteCodes: [], channels: [] },
    defaultPunishment: "warn",
    supportsTimeout: true,
    supportsEscalation: true,
    evaluate: evaluateLinks,
    validate: config => {
      const c = config as BotConfigs["links"];
      return c.mode !== "block_all" && c.domains.length === 0 ? "Для режима списка добавьте хотя бы один домен." : null;
    },
  },
  channelPolicy: {
    kind: "channelPolicy", engine: "bot", order: 24,
    title: { ru: "Требования к каналам", en: "Channel requirements" },
    description: { ru: "Каналы, где разрешены только ссылки или только медиа.", en: "Channels where only links or only media are allowed." },
    fields: [
      channelList("linkOnly", { ru: "Только ссылки", en: "Links only" }, [], 50),
      channelList("mediaOnly", { ru: "Только медиа", en: "Media only" }, [], 50),
      { type: "enum", key: "media", label: { ru: "Тип медиа", en: "Media type" }, values: ["any", "image", "video"], labels: MEDIA_LABELS, default: "any" },
    ],
    defaults: { linkOnly: [], mediaOnly: [], media: "any" },
    defaultPunishment: "warn",
    supportsTimeout: true,
    supportsEscalation: true,
    evaluate: evaluateChannelPolicy,
    validate: config => {
      const c = config as BotConfigs["channelPolicy"];
      if (!c.linkOnly.length && !c.mediaOnly.length) return "Выберите хотя бы один канал.";
      const overlap = c.linkOnly.find(id => c.mediaOnly.includes(id));
      return overlap ? "Канал не может быть одновременно «только ссылки» и «только медиа»." : null;
    },
  },
  attachments: {
    kind: "attachments", engine: "bot", order: 25,
    title: { ru: "Опасные вложения", en: "Dangerous attachments" },
    description: { ru: "Блокирует исполняемые и подозрительные файлы.", en: "Blocks executable and suspicious files." },
    fields: [
      textList("extensions", { ru: "Расширения", en: "Extensions" }, ["exe", "scr", "bat", "cmd", "com", "pif", "msi", "ps1", "vbs", "js", "jar", "lnk", "iso", "hta"], 100, 20, { normalize: "extension", placeholder: "exe", hint: { ru: "Без точки, по одному в строке.", en: "No dot, one per line." } }),
      textList("mimeTypes", { ru: "MIME-типы", en: "MIME types" }, ["application/x-msdownload", "application/x-msdos-program", "application/x-executable", "application/java-archive"], 100, 100, { normalize: "mime", placeholder: "application/x-msdownload" }),
    ],
    defaults: { extensions: ["exe", "scr", "bat", "cmd", "com", "pif", "msi", "ps1", "vbs", "js", "jar", "lnk", "iso", "hta"], mimeTypes: ["application/x-msdownload", "application/x-msdos-program", "application/x-executable", "application/java-archive"] },
    defaultPunishment: "warn",
    supportsTimeout: true,
    supportsEscalation: true,
    evaluate: evaluateAttachments,
    validate: config => {
      const c = config as BotConfigs["attachments"];
      return c.extensions.length || c.mimeTypes.length ? null : "Добавьте хотя бы одно расширение или MIME-тип.";
    },
  },
};

export const RULE_LIST: readonly RuleDefinition[] = Object.values(RULES).sort((a, b) => a.order - b.order);
export const RULE_KINDS: readonly RuleKind[] = RULE_LIST.map(rule => rule.kind);
export const NATIVE_RULES: readonly RuleDefinition[] = RULE_LIST.filter(rule => rule.engine === "discord");
export const BOT_RULES: readonly RuleDefinition[] = RULE_LIST.filter(rule => rule.engine === "bot");

export function ruleTitle(kind: RuleKind, lang: Locale): string {
  return RULES[kind].title[lang];
}

export function defaultSettings(): AutomodSettings {
  return { enabled: true, exemptRoleIds: [], exemptChannelIds: [], trapChannelId: null, alertChannelId: null, exemptModerators: true };
}

export function defaultRule(kind: RuleKind): Rule {
  const def = RULES[kind];
  return {
    id: null,
    guildId: "",
    engine: def.engine,
    kind,
    enabled: false,
    config: structuredClone(def.defaults),
    punishment: def.defaultPunishment,
    timeoutSeconds: DEFAULT_TIMEOUT_SECONDS,
    escalation: false,
    externalId: null,
    syncState: "synced",
    syncError: null,
    updatedAt: 0,
  } as Rule;
}

export function ruleInput(rule: Rule): RuleInput {
  return { kind: rule.kind, engine: rule.engine, enabled: rule.enabled, config: rule.config, punishment: rule.punishment, timeoutSeconds: rule.timeoutSeconds, escalation: rule.escalation };
}

export function ruleChannelIds(input: Pick<RuleInput, "kind" | "config">): string[] {
  const config = input.config as Record<string, unknown>;
  return RULES[input.kind].fields.filter(field => field.type === "channelList").flatMap(field => Array.isArray(config[field.key]) ? config[field.key] as string[] : []);
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): ParseResult<never> => ({ ok: false, error });

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function bool(value: unknown, fallback: boolean): boolean | null {
  if (value === undefined) return fallback;
  return typeof value === "boolean" ? value : null;
}

function normalizeItem(item: string, mode: FieldSpec & { type: "textList" }): string {
  let value = item.trim();
  if (mode.normalize === "lower") value = value.toLowerCase();
  if (mode.normalize === "domain") value = value.replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();
  if (mode.normalize === "extension") value = value.replace(/^\./, "").toLowerCase();
  if (mode.normalize === "mime") value = value.toLowerCase();
  return value;
}

function parseField(field: FieldSpec, raw: unknown): ParseResult<unknown> {
  if (raw === undefined) return { ok: true, value: structuredClone(field.default) };
  if (field.type === "int") {
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < field.min || raw > field.max) return fail(`«${field.label.ru}» должно быть целым числом от ${field.min} до ${field.max}.`);
    return { ok: true, value: raw };
  }
  if (field.type === "toggle") {
    const value = bool(raw, field.default);
    return value === null ? fail(`«${field.label.ru}» должно быть да/нет.`) : { ok: true, value };
  }
  if (field.type === "enum") {
    if (typeof raw !== "string" || !field.values.includes(raw)) return fail(`Некорректное значение «${field.label.ru}».`);
    return { ok: true, value: raw };
  }
  if (field.type === "presetList") {
    if (!Array.isArray(raw) || raw.some(value => typeof value !== "string" || !PRESETS.includes(value as Preset))) return fail("Некорректный список готовых слов.");
    return { ok: true, value: [...new Set(raw as Preset[])] };
  }
  if (field.type === "channelList") {
    if (!Array.isArray(raw) || raw.length > field.maxItems || raw.some(value => !isSnowflake(value))) return fail(`«${field.label.ru}»: некорректный список каналов.`);
    return { ok: true, value: [...new Set(raw as string[])] };
  }
  if (!Array.isArray(raw) || raw.some(value => typeof value !== "string")) return fail(`«${field.label.ru}»: ожидается список строк.`);
  const values: string[] = [];
  for (const item of raw as string[]) {
    const value = normalizeItem(item, field);
    if (!value) continue;
    if (value.length > field.maxLength) return fail(`«${field.label.ru}»: строка длиннее ${field.maxLength} символов.`);
    if (!values.includes(value)) values.push(value);
  }
  if (values.length > field.maxItems) return fail(`«${field.label.ru}»: не больше ${field.maxItems} значений.`);
  return { ok: true, value: values };
}

export function parseConfig<K extends RuleKind>(kind: K, raw: unknown): ParseResult<ConfigByKind[K]> {
  const def = RULES[kind];
  const object = record(raw ?? {});
  if (!object) return fail("Конфигурация правила должна быть объектом.");
  const allowed = new Set(def.fields.map(field => field.key));
  for (const key of Object.keys(object)) if (!allowed.has(key)) return fail(`Неизвестное поле правила: ${key}.`);
  const values: Record<string, unknown> = {};
  for (const field of def.fields) {
    const parsed = parseField(field, object[field.key]);
    if (!parsed.ok) return parsed;
    values[field.key] = parsed.value;
  }
  const config = values as ConfigByKind[K];
  if (def.validate) {
    const error = def.validate(config as RuleConfig);
    if (error) return fail(error);
  }
  return { ok: true, value: config };
}

export function parseRuleInput(raw: unknown): ParseResult<RuleInput> {
  const object = record(raw);
  if (!object) return fail("Некорректное правило.");
  if (typeof object.kind !== "string" || !(object.kind in RULES)) return fail("Неизвестное правило.");
  const kind = object.kind as RuleKind;
  const def = RULES[kind];
  if (object.engine !== def.engine) return fail("Движок правила не соответствует типу.");
  const enabled = bool(object.enabled, false);
  if (enabled === null) return fail("Некорректное состояние правила.");
  const escalation = bool(object.escalation, false);
  if (escalation === null) return fail("Некорректная эскалация.");
  if (typeof object.punishment !== "string" || !PUNISHMENTS.includes(object.punishment as Punishment)) return fail("Некорректное наказание.");
  const punishment = object.punishment as Punishment;
  if (escalation && punishment !== "timeout") return fail("Эскалация доступна только для тайм-аута.");
  const timeoutSeconds = object.timeoutSeconds === undefined ? DEFAULT_TIMEOUT_SECONDS : object.timeoutSeconds;
  if (typeof timeoutSeconds !== "number" || !Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > MAX_TIMEOUT_SECONDS) return fail("Тайм-аут должен быть от 1 секунды до 28 дней.");
  const config = parseConfig(kind, object.config ?? {});
  if (!config.ok) return config;
  return { ok: true, value: { kind, engine: def.engine, enabled, config: config.value, punishment, timeoutSeconds, escalation } };
}

export function parseSettingsInput(raw: unknown): ParseResult<AutomodSettings> {
  const object = record(raw);
  if (!object) return fail("Некорректные общие настройки.");
  const enabled = bool(object.enabled, true);
  if (enabled === null) return fail("Некорректное состояние автомодерации.");
  const exemptModerators = bool(object.exemptModerators, true);
  if (exemptModerators === null) return fail("Некорректная настройка модераторов.");
  const roleIds = object.exemptRoleIds ?? [];
  if (!Array.isArray(roleIds) || roleIds.length > 20 || roleIds.some(value => !isSnowflake(value))) return fail("Не больше 20 корректных ролей-исключений.");
  const channelIds = object.exemptChannelIds ?? [];
  if (!Array.isArray(channelIds) || channelIds.length > 50 || channelIds.some(value => !isSnowflake(value))) return fail("Не больше 50 корректных каналов-исключений.");
  if (!isSnowflakeOrNull(object.trapChannelId ?? null)) return fail("Некорректный trap-канал.");
  if (!isSnowflakeOrNull(object.alertChannelId ?? null)) return fail("Некорректный канал уведомлений.");
  return {
    ok: true,
    value: {
      enabled,
      exemptRoleIds: [...new Set(roleIds as string[])],
      exemptChannelIds: [...new Set(channelIds as string[])],
      trapChannelId: (object.trapChannelId ?? null) as string | null,
      alertChannelId: (object.alertChannelId ?? null) as string | null,
      exemptModerators,
    },
  };
}

function displayValue(field: FieldSpec, value: unknown, lang: Locale): unknown {
  if (field.type === "enum") return field.labels[String(value)]?.[lang] ?? value;
  if (field.type === "presetList") return (value as Preset[]).map(preset => PRESET_LABELS[preset][lang]).join(", ");
  if (field.type === "channelList") return (value as string[]).map(channelRef).join(", ");
  if (field.type === "toggle") return value ? "Да" : "Нет";
  if (field.type === "textList") return (value as string[]).join(", ");
  return field.suffix ? `${value}${field.suffix}` : value;
}

export function describeRule(input: Pick<RuleInput, "kind" | "enabled" | "config" | "punishment" | "timeoutSeconds" | "escalation">, lang: Locale): Record<string, unknown> {
  const def = RULES[input.kind];
  const config = input.config as Record<string, unknown>;
  const result: Record<string, unknown> = { "Включено": input.enabled ? "Да" : "Нет" };
  for (const field of def.fields) result[field.label[lang]] = displayValue(field, config[field.key], lang);
  result["Наказание"] = PUNISHMENT_LABELS[input.punishment][lang];
  if (input.punishment === "timeout") result["Тайм-аут"] = `${input.timeoutSeconds} с`;
  result["Эскалация"] = input.escalation ? "Да" : "Нет";
  return result;
}

export function describeSettings(settings: AutomodSettings): Record<string, unknown> {
  return {
    "Автомодерация": settings.enabled ? "Включена" : "Выключена",
    "Роли-исключения": settings.exemptRoleIds.map(id => `<@&${id}>`).join(", "),
    "Каналы-исключения": settings.exemptChannelIds.map(channelRef).join(", "),
    "Trap-канал": settings.trapChannelId ? channelRef(settings.trapChannelId) : null,
    "Канал уведомлений": settings.alertChannelId ? channelRef(settings.alertChannelId) : null,
    "Не трогать модераторов": settings.exemptModerators ? "Да" : "Нет",
  };
}

export function evaluateFlood(config: RuleConfig, features: MessageFeatures, entries: readonly WindowEntry[]): DetectionData | null {
  const c = config as BotConfigs["flood"];
  if (entries.length >= c.messages) return { evidence: `Сообщений: ${entries.length}`, burst: [...entries] };
  if (!features.canonical) return null;
  const same = entries.filter(entry => entry.text === features.canonical);
  if (same.length >= c.duplicates) return { evidence: `Повторов: ${same.length}`, burst: same };
  if (!c.fuzzy || features.canonical.length < 8) return null;
  const near = entries.filter(entry => entry.text.length >= 8 && similarity(entry.text, features.canonical) >= 0.85);
  return near.length >= c.duplicates ? { evidence: `Похожих сообщений: ${near.length}`, burst: near } : null;
}

export function evaluateEmoji(config: RuleConfig, features: MessageFeatures, entries: readonly WindowEntry[]): DetectionData | null {
  const c = config as BotConfigs["emoji"];
  if (features.emojiCount > c.maxPerMessage) return { evidence: `Эмодзи: ${features.emojiCount}` };
  const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
  return total > c.maxInWindow ? { evidence: `Эмодзи в окне: ${total}`, burst: [...entries] } : null;
}
