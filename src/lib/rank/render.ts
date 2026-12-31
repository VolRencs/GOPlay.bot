import { crc32, deflateSync } from "node:zlib";
import type { Scene } from "welcome-render";
import type { Locale } from "../../contracts/locales.ts";
import { avatarCache } from "../discord-avatar.ts";
import { rankTr, trFor } from "../i18n.ts";
import { getWelcomeRenderer } from "../welcome-render.ts";
import { rankCardDesign, type RankCardDesign } from "./designs.ts";
import {
  RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS, RANK_BAR_WIDTH, RANK_CARD_HEIGHT, RANK_CARD_WIDTH,
  RANK_LEVEL_X, RANK_RANK_X, RANK_RENDER_SCALE, RANK_TEXT_CENTER_X,
  paintRankCard,
} from "./art.ts";
import type { RankCardData } from "./service.ts";

export { RANK_CARD_WIDTH, RANK_CARD_HEIGHT } from "./art.ts";

function pngChunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(data, crc32(typeBytes)), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

export function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw, { level: 6 })),
    pngChunk("IEND", new Uint8Array()),
  ]);
}

export function renderRankCardBackground(design: RankCardDesign, progress: number): Uint8Array {
  const canvas = paintRankCard(design, progress, 1, RANK_RENDER_SCALE);
  return new Uint8Array(encodePng(RANK_CARD_WIDTH, RANK_CARD_HEIGHT, canvas.pixels));
}


export type RankCardRenderInput = {
  data: RankCardData;
  displayName: string;
  guildName: string;
  avatarUrl: string;
  lang: Locale;
};

const NUMBER_FORMATS: Record<Locale, Intl.NumberFormat> = {
  ru: new Intl.NumberFormat("ru-RU"),
  en: new Intl.NumberFormat("en-US"),
};

function formatNumber(value: number, lang: Locale): string {
  return NUMBER_FORMATS[lang].format(value);
}

type RankText = (key: "cardHours" | "cardMinutes", vars?: Record<string, string | number>) => string;

function formatVoice(seconds: number, lang: Locale, t: RankText): string {
  if (seconds < 60) return `${seconds} ${lang === "en" ? "s" : "с"}`;
  if (seconds < 3600) return t("cardMinutes", { n: String(Math.floor(seconds / 60)) });
  return t("cardHours", { n: String(Math.floor(seconds / 3600)) });
}

function estimateTextWidth(text: string, size: number, weight: number): number {
  let units = 0;
  for (const char of text) {
    if (char === " ") units += 0.28;
    else if (".,:;!'|".includes(char)) units += 0.24;
    else if ("ilI1".includes(char)) units += 0.28;
    else if ("mwMW".includes(char)) units += 0.82;
    else if (char === "·") units += 0.34;
    else if (/[A-ZА-ЯЁ]/.test(char)) units += 0.66;
    else if (/[a-zа-яё]/.test(char)) units += 0.54;
    else if (/\d/.test(char)) units += 0.56;
    else units += 0.72;
  }
  return units * size * (weight >= 600 ? 1.04 : 1);
}

function fitText(text: string, maxWidth: number, preferredSize: number, minimumSize: number, weight: number): { text: string; size: number } {
  let size = preferredSize;
  while (size > minimumSize && estimateTextWidth(text, size, weight) > maxWidth) size -= 1;
  if (estimateTextWidth(text, size, weight) <= maxWidth) return { text, size };
  const chars = [...text];
  while (chars.length > 1 && estimateTextWidth(`${chars.join("").trimEnd()}…`, size, weight) > maxWidth) chars.pop();
  return { text: `${chars.join("").trimEnd()}…`, size };
}

export async function renderRankCard(input: RankCardRenderInput): Promise<Buffer> {
  const design = rankCardDesign(input.data.card)!;
  const background = renderRankCardBackground(design, input.data.progress);
  const avatar = input.avatarUrl ? await avatarCache.get(input.avatarUrl) : null;
  const t = trFor(rankTr, input.lang);
  const p = design.palette;
  const rawName = input.displayName.trim().slice(0, 32) || input.displayName;
  const rawGuild = input.guildName.trim().slice(0, 40);
  const rawStats = [
    `${t("cardMessages")}: ${formatNumber(input.data.messages, input.lang)}`,
    `${t("cardVoice")}: ${formatVoice(input.data.voiceSeconds, input.lang, t)}`,
    `${t("cardTracks")}: ${formatNumber(input.data.musicTracks, input.lang)}`,
    `${t("cardAchievements")}: ${input.data.unlockedAchievements}/${input.data.totalAchievements}`,
  ].join("  ·  ");
  const xpText = input.data.needed > 0
    ? t("cardXp", { current: formatNumber(input.data.current, input.lang), needed: formatNumber(input.data.needed, input.lang) })
    : `${formatNumber(input.data.xp, input.lang)} XP`;
  const name = fitText(rawName, RANK_BAR_WIDTH, 34, 25, 700);
  const guild = rawGuild ? fitText(rawGuild, RANK_BAR_WIDTH, 16, 13, 400) : null;
  const stats = fitText(rawStats, RANK_BAR_WIDTH, 15, 12, 400);
  const texts: Scene["texts"] = [
    { text: name.text, x: RANK_TEXT_CENTER_X, y: 94, size: name.size, color: p.text, weight: 700 },
    ...(guild ? [{ text: guild.text, x: RANK_TEXT_CENTER_X, y: 126, size: guild.size, color: p.muted }] : []),
    { text: t("cardLevel", { level: String(input.data.level) }), x: RANK_LEVEL_X, y: 184, size: 26, color: p.accent, weight: 700 },
    { text: t("cardRank", { rank: String(input.data.rank) }), x: RANK_RANK_X, y: 184, size: 26, color: p.accent2, weight: 700 },
    { text: xpText, x: RANK_TEXT_CENTER_X, y: 236, size: 15, color: p.muted },
    { text: stats.text, x: RANK_TEXT_CENTER_X, y: 308, size: stats.size, color: p.muted },
  ];
  const scene: Scene = {
    width: RANK_CARD_WIDTH,
    height: RANK_CARD_HEIGHT,
    background,
    overlay: { color: "#000000", opacity: 0.02 },
    ...(avatar ? { avatar, avatarEllipse: { cx: RANK_AVATAR_CENTER, cy: RANK_AVATAR_CENTER, rx: RANK_AVATAR_RADIUS, ry: RANK_AVATAR_RADIUS } } : {}),
    texts,
    format: "png",
  };
  const renderer = await getWelcomeRenderer();
  return renderer.renderAsync(scene);
}
