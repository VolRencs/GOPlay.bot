import type { Bi } from "../i18n.ts";
import type { BotConfigs, DetectionData, FloodScope, MediaMode, Punishment, RuleConfig, WindowEntry } from "./rules.ts";

export const MEDIA_LABELS: Record<MediaMode, Bi> = {
  any: { ru: "Фото и видео", en: "Images and videos" },
  image: { ru: "Только фото", en: "Images only" },
  video: { ru: "Только видео", en: "Videos only" },
};

export const evaluateCaps = (config: RuleConfig, features: MessageFeatures): DetectionData | null => {
  const c = config as BotConfigs["caps"];
  if (features.caps.letters < c.minLetters) return null;
  if (features.caps.percent < c.percent) return null;
  return { evidence: `Заглавные: ${features.caps.percent}%` };
};

export const evaluateLinks = (config: RuleConfig, features: MessageFeatures): DetectionData | null => {
  const c = config as BotConfigs["links"];
  if (c.channels.length && !c.channels.includes(features.channelId)) return null;
  if (c.blockInvites) {
    const blocked = features.invites.find(code => !c.allowInviteCodes.includes(code));
    if (blocked) return { evidence: `Инвайт: ${blocked}` };
  }
  if (!c.blockLinks) return null;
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

export const evaluateChannelPolicy = (config: RuleConfig, features: MessageFeatures): DetectionData | null => {
  const c = config as BotConfigs["channelPolicy"];
  if (c.linkOnly.includes(features.channelId) && !features.hasLink) return { evidence: "В канале разрешены только ссылки" };
  if (c.mediaOnly.includes(features.channelId)) {
    const allowed = c.media === "any" ? features.hasMedia : features.mediaTypes.has(c.media);
    if (!allowed) return { evidence: `В канале разрешено только медиа: ${MEDIA_LABELS[c.media].ru}` };
  }
  return null;
};

export const evaluateAttachments = (config: RuleConfig, features: MessageFeatures): DetectionData | null => {
  const c = config as BotConfigs["attachments"];
  const match = features.attachments.find(attachment => c.extensions.includes(attachment.extension) || (attachment.contentType !== null && c.mimeTypes.includes(attachment.contentType.toLowerCase())));
  return match ? { evidence: `Вложение: ${match.name}` } : null;
};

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

export const punishmentRank: Record<Punishment, number> = { none: 0, warn: 1, timeout: 2, kick: 3, ban: 4 };

export function strongest(left: Punishment, right: Punishment): Punishment {
  return punishmentRank[right] > punishmentRank[left] ? right : left;
}

export function escalationFactor(count: number): number {
  return 2 ** Math.min(4, Math.max(0, count));
}

export function escalatedTimeoutMs(baseSeconds: number, count: number, escalation: boolean, maxMs: number): number {
  const base = Math.max(1, baseSeconds) * 1000;
  return Math.min(maxMs, escalation ? base * escalationFactor(count) : base);
}

const buckets = new Map<string, WindowEntry[]>();
const nativeSeen = new Map<string, number>();
const enforcedSeen = new Map<string, number>();
const punishmentSeen = new Map<string, number>();
const MAX_BUCKET = 500;
const MAX_BUCKETS = 20_000;
const MAX_AGE_MS = 61 * 60_000;
const NATIVE_TTL_MS = 10_000;
const ENFORCEMENT_TTL_MS = 30_000;
const MAX_SEEN = 50_000;

export function windowKey(guildId: string, userId: string, kind: string, scope: FloodScope, channelId: string): string {
  return `${guildId}:${userId}:${kind}:${scope === "channel" ? channelId : "*"}`;
}

export function recordWindow(key: string, entry: WindowEntry, windowSeconds: number): WindowEntry[] {
  const cutoff = entry.at - windowSeconds * 1000;
  let values = buckets.get(key);
  if (!values) {
    if (buckets.size >= MAX_BUCKETS) buckets.delete(buckets.keys().next().value!);
    values = [];
    buckets.set(key, values);
  }
  let drop = 0;
  while (drop < values.length && values[drop]!.at < cutoff) drop++;
  if (drop > 0) values.splice(0, drop);
  values.push(entry);
  if (values.length > MAX_BUCKET) values.splice(0, values.length - MAX_BUCKET);
  return values;
}


function setBounded(map: Map<string, number>, key: string, value: number): void {
  if (map.size >= MAX_SEEN && !map.has(key)) map.delete(map.keys().next().value!);
  map.set(key, value);
}

function makeClaim(map: Map<string, number>, defaultTtlMs: number) {
  return (key: string, ttlMs = defaultTtlMs): boolean => {
    const now = Date.now();
    const last = map.get(key);
    if (last !== undefined && now - last < ttlMs) return false;
    setBounded(map, key, now);
    return true;
  };
}

export const claimNative = makeClaim(nativeSeen, NATIVE_TTL_MS);
export const claimEnforcement = makeClaim(enforcedSeen, ENFORCEMENT_TTL_MS);
export const claimPunishment = makeClaim(punishmentSeen, 0);

export function releasePunishment(key: string): void {
  punishmentSeen.delete(key);
}

export function pruneAutomodState(): void {
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const [key, values] of buckets) {
    const last = values[values.length - 1];
    if (!last || last.at < cutoff) buckets.delete(key);
  }
  const now = Date.now();
  for (const [key, at] of nativeSeen) if (at < now - NATIVE_TTL_MS) nativeSeen.delete(key);
  for (const [key, at] of enforcedSeen) if (at < now - ENFORCEMENT_TTL_MS) enforcedSeen.delete(key);
  for (const [key, at] of punishmentSeen) if (at < now - MAX_AGE_MS) punishmentSeen.delete(key);
}

export function resetAutomodState(): void {
  buckets.clear();
  nativeSeen.clear();
  enforcedSeen.clear();
  punishmentSeen.clear();
}

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const DOMAIN_RE = /(?:^|[\s(<])((?:[a-z0-9а-яё](?:[a-z0-9а-яё-]*[a-z0-9а-яё])?\.)+[a-zа-яё]{2,})(?=[\s)>\].,!?;:]|$)/giu;
const INVITE_RE = /(?:discord(?:app)?\.(?:gg|com\/invite)|discord\.me|dsc\.gg|inv\.wtf|discord\.io)\/([a-z0-9-]+)/giu;
const CUSTOM_EMOJI_RE = /<a?:\w+:\d+>/g;
const EMOJI_GRAPHEME_RE = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|[0-9#*]\uFE0F?\u20E3/u;
const SEGMENTER = new Intl.Segmenter("en", { granularity: "grapheme" });
const FILE_TLDS = new Set(["md", "js", "ts", "tsx", "jsx", "json", "txt", "css", "html", "htm", "pdf", "png", "jpg", "jpeg", "webp", "gif", "svg", "xml", "yml", "yaml", "py", "rb", "go", "rs", "java", "c", "h", "cpp", "sh", "log", "csv", "zip", "rar", "7z", "mp3", "mp4", "mov", "avi", "webm", "toml", "ini", "conf", "lock", "map"]);
const HOMOGLYPHS: Record<string, string> = { "а": "a", "в": "b", "е": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g" };
const HOMOGLYPH_RE = new RegExp(`[${Object.keys(HOMOGLYPHS).join("")}]`, "g");

type AttachmentFeature = { name: string; extension: string; contentType: string | null };
type FeatureInput = {
  channelId: string;
  content: string;
  attachments: readonly { name: string; contentType: string | null }[];
  embeds: readonly { url?: string | null; image?: { url?: string | null } | null; video?: { url?: string | null } | null; thumbnail?: { url?: string | null } | null }[];
  stickerCount: number;
};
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

export function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(/[\u200B-\u200F\u2060\uFEFF]/g, "").replace(/\s+/g, " ").trim();
}

function deobfuscateLinks(text: string): string {
  return normalizeText(text)
    .replace(/\[\s*\.\s*\]|\(\s*\.\s*\)|\{\s*\.\s*\}/g, ".")
    .replace(/(?<=[\p{L}\p{N}-])\s+(?:dot|точка)\s+(?=[\p{L}\p{N}-])/giu, ".")
    .replace(/(?<=[\p{L}\p{N}-])\s+\.\s+(?=[\p{L}\p{N}-])/gu, ".")
    .replace(/(?<=[\p{L}\p{N}-])\s+\.(?=[\p{L}\p{N}-])/gu, ".");
}

function stripTrailing(value: string): string {
  return value.replace(/[),.;!?]+$/g, "");
}

function hostOf(value: string): string | null {
  const withProtocol = value.startsWith("www.") ? `https://${value}` : value;
  const host = URL.parse(withProtocol)?.hostname.toLowerCase().replace(/\.$/, "");
  return host || null;
}

function isLikelyDomain(host: string): boolean {
  const labels = host.split(".");
  const tld = labels.at(-1) ?? "";
  return tld.length >= 2 && !FILE_TLDS.has(tld);
}

export function matchDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function similarityCanonical(leftText: string, rightText: string): number {
  if (leftText === rightText) return 1;
  if (leftText.length < 3 || rightText.length < 3) return 0;
  const grams = (value: string) => {
    const result = new Set<string>();
    for (let i = 0; i <= value.length - 3; i++) result.add(value.slice(i, i + 3));
    return result;
  };
  const left = grams(leftText);
  const right = grams(rightText);
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared++;
  return shared / (left.size + right.size - shared);
}

export function similarity(a: string, b: string): number {
  return similarityCanonical(canonical(a), canonical(b));
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

function canonical(text: string): string {
  return normalizeText(text)
    .toLowerCase()
    .replace(HOMOGLYPH_RE, char => HOMOGLYPHS[char] ?? char)
    .replace(/[\p{Cf}]/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function capsOf(text: string): { letters: number; percent: number } {
  const withoutUrls = text.replace(URL_RE, " ").replace(CUSTOM_EMOJI_RE, " ");
  const letters = [...withoutUrls].filter(char => /\p{L}/u.test(char));
  if (!letters.length) return { letters: 0, percent: 0 };
  const upper = letters.filter(char => char.toUpperCase() === char && char.toLowerCase() !== char).length;
  return { letters: letters.length, percent: Math.round((upper / letters.length) * 100) };
}

function emojiCount(text: string): number {
  let count = (text.match(CUSTOM_EMOJI_RE) ?? []).length;
  const withoutCustom = text.replace(CUSTOM_EMOJI_RE, " ");
  for (const part of SEGMENTER.segment(withoutCustom)) {
    if (EMOJI_GRAPHEME_RE.test(part.segment)) count++;
  }
  return count;
}

function attachmentMediaType(contentType: string | null, extension: string): "image" | "video" | null {
  if (contentType?.startsWith("image/")) return "image";
  if (contentType?.startsWith("video/")) return "video";
  if (["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "svg"].includes(extension)) return "image";
  if (["mp4", "mov", "webm", "avi", "mkv", "m4v"].includes(extension)) return "video";
  return null;
}

type FeatureNeeds = {
  links?: boolean;
  emoji?: boolean;
  caps?: boolean;
  media?: boolean;
  canonical?: boolean;
};

export function extractFeatures(input: FeatureInput, needs: FeatureNeeds = {}): MessageFeatures {
  const links = needs.links !== false;
  const media = needs.media !== false;
  const linkText = links ? deobfuscateLinks(input.content) : "";
  const hostSet = new Set<string>();
  const invites: string[] = [];
  const inviteHosts: string[] = [];
  if (links) {
    const urls = [...linkText.matchAll(URL_RE)].map(match => stripTrailing(match[0]));
    const addHost = (host: string | null) => { if (host) hostSet.add(host); };
    for (const url of urls) addHost(hostOf(url));
    for (const match of linkText.matchAll(DOMAIN_RE)) {
      const host = hostOf(`https://${match[1]}`);
      if (host && isLikelyDomain(host)) addHost(host);
    }
    for (const embed of input.embeds) {
      for (const value of [embed.url, embed.image?.url, embed.video?.url, embed.thumbnail?.url]) {
        if (typeof value === "string") addHost(hostOf(value));
      }
    }
    const inviteMatches = [...linkText.matchAll(INVITE_RE)];
    invites.push(...inviteMatches.map(match => match[1]!.toLowerCase()));
    inviteHosts.push(...new Set(inviteMatches.map(match => hostOf(`https://${match[0]}`)).filter((host): host is string => host !== null)));
  }
  const hosts = [...hostSet];
  const attachments = media
    ? input.attachments.map(attachment => ({ name: attachment.name, extension: extensionOf(attachment.name), contentType: attachment.contentType }))
    : [];
  const mediaTypes = new Set<"image" | "video">();
  if (media) {
    for (const attachment of attachments) {
      const type = attachmentMediaType(attachment.contentType, attachment.extension);
      if (type) mediaTypes.add(type);
    }
    for (const embed of input.embeds) {
      if (embed.image?.url || embed.thumbnail?.url) mediaTypes.add("image");
      if (embed.video?.url) mediaTypes.add("video");
    }
    if (input.stickerCount > 0) mediaTypes.add("image");
  }
  return {
    channelId: input.channelId,
    canonical: needs.canonical === false ? "" : canonical(input.content),
    hosts,
    invites,
    inviteHosts,
    emojiCount: needs.emoji === false ? 0 : emojiCount(input.content),
    attachments,
    mediaTypes,
    hasMedia: mediaTypes.size > 0,
    hasLink: hosts.length > 0 || invites.length > 0,
    caps: needs.caps === false ? { letters: 0, percent: 0 } : capsOf(input.content),
  };
}
