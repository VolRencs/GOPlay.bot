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
