import { deflateSync } from "node:zlib";
import type { Scene } from "welcome-render";
import type { Locale } from "../../contracts/locales.ts";
import { avatarCache } from "../discord-avatar.ts";
import { rankTr } from "../i18n.ts";
import { trFor } from "../i18n.ts";
import { getWelcomeRenderer } from "../welcome-render.ts";
import { rankCardDesign, DEFAULT_RANK_CARD, type RankCardDesign, type RankCardPalette } from "./designs.ts";
import type { RankCardData } from "./service.ts";

export const RANK_CARD_WIDTH = 1000;
export const RANK_CARD_HEIGHT = 340;
const BAR_X = 330;
const BAR_Y = 252;
const BAR_WIDTH = 600;
const BAR_HEIGHT = 18;
const AVATAR_CENTER = 150;
const AVATAR_RADIUS = 76;

type RGB = [number, number, number];

function parseHex(hex: string): RGB {
  const value = hex.replace("#", "");
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

function mix(left: RGB, right: RGB, t: number): RGB {
  const clamped = Math.min(1, Math.max(0, t));
  return [
    Math.round(left[0] + (right[0] - left[0]) * clamped),
    Math.round(left[1] + (right[1] - left[1]) * clamped),
    Math.round(left[2] + (right[2] - left[2]) * clamped),
  ];
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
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

class Canvas {
  readonly pixels: Uint8Array;
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width * height * 3);
  }

  blend(x: number, y: number, color: RGB, alpha = 1): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || alpha <= 0) return;
    const index = (y * this.width + x) * 3;
    const a = Math.min(1, alpha);
    this.pixels[index] = Math.round(this.pixels[index]! * (1 - a) + color[0] * a);
    this.pixels[index + 1] = Math.round(this.pixels[index + 1]! * (1 - a) + color[1] * a);
    this.pixels[index + 2] = Math.round(this.pixels[index + 2]! * (1 - a) + color[2] * a);
  }

  rect(x: number, y: number, width: number, height: number, color: RGB, alpha = 1): void {
    for (let py = Math.max(0, y); py < Math.min(this.height, y + height); py++) {
      for (let px = Math.max(0, x); px < Math.min(this.width, x + width); px++) this.blend(px, py, color, alpha);
    }
  }

  circle(cx: number, cy: number, radius: number, color: RGB, alpha = 1): void {
    const r2 = radius * radius;
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(this.height - 1, Math.ceil(cy + radius)); y++) {
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(this.width - 1, Math.ceil(cx + radius)); x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) this.blend(x, y, color, alpha);
      }
    }
  }

  ring(cx: number, cy: number, radius: number, thickness: number, color: RGB, alpha = 1): void {
    const outer = radius * radius;
    const inner = Math.max(0, radius - thickness) ** 2;
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(this.height - 1, Math.ceil(cy + radius)); y++) {
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(this.width - 1, Math.ceil(cx + radius)); x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = dx * dx + dy * dy;
        if (d <= outer && d >= inner) this.blend(x, y, color, alpha);
      }
    }
  }
}

function drawPattern(canvas: Canvas, design: RankCardDesign, palette: Record<keyof RankCardPalette, RGB>): void {
  const accent = palette.accent;
  const accent2 = palette.accent2;
  const panel = palette.panel;
  const pattern = design.pattern;
  if (pattern === "minimal") {
    canvas.circle(880, 40, 190, accent, 0.14);
    canvas.circle(60, 320, 160, accent2, 0.1);
  } else if (pattern === "grid") {
    for (let x = 0; x < canvas.width; x += 48) canvas.rect(x, 0, 1, canvas.height, accent, 0.12);
    for (let y = 0; y < canvas.height; y += 48) canvas.rect(0, y, canvas.width, 1, accent, 0.1);
  } else if (pattern === "waves") {
    for (let line = 0; line < 4; line++) {
      for (let x = 0; x < canvas.width; x++) {
        const y = Math.round(60 + line * 58 + Math.sin((x / 90) + line * 0.9) * 24);
        canvas.rect(x, y, 1, 3, line % 2 ? accent2 : accent, 0.24);
      }
    }
    canvas.circle(880, 70, 34, accent, 0.18);
    canvas.circle(920, 112, 18, accent2, 0.25);
  } else if (pattern === "bars") {
    for (let index = 0; index < 26; index++) {
      const x = 700 + index * 11;
      const height = 26 + Math.abs(Math.sin(index * 0.8)) * 90;
      canvas.rect(x, 20, 6, Math.round(height), index % 2 ? accent2 : accent, 0.22);
    }
    canvas.circle(140, 310, 150, accent, 0.08);
  } else if (pattern === "crown") {
    for (let index = 0; index < 9; index++) {
      const x = 820 + index * 16;
      canvas.rect(x, 0, 3, 180 - index * 12, accent, 0.16);
    }
    canvas.circle(880, 64, 42, accent, 0.24);
    canvas.ring(880, 64, 56, 3, accent2, 0.35);
  } else if (pattern === "confetti") {
    let seed = 1234567;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0xffffffff; };
    for (let index = 0; index < 70; index++) {
      const x = Math.floor(560 + rand() * 430);
      const y = Math.floor(rand() * 300);
      const size = 3 + Math.floor(rand() * 5);
      const color = rand() > 0.5 ? accent : accent2;
      canvas.rect(x, y, size, size, color, 0.35);
    }
    canvas.circle(100, 50, 120, accent2, 0.12);
  } else if (pattern === "seal") {
    canvas.ring(880, 76, 58, 5, accent, 0.3);
    canvas.ring(880, 76, 44, 3, accent2, 0.35);
    canvas.circle(880, 76, 30, accent, 0.16);
    canvas.rect(0, 0, 6, canvas.height, accent, 0.3);
  } else if (pattern === "vinyl") {
    canvas.circle(890, 66, 88, panel, 0.6);
    for (const radius of [80, 68, 56, 44]) canvas.ring(890, 66, radius, 3, accent, 0.26);
    canvas.circle(890, 66, 16, accent2, 0.65);
    for (let index = 0; index < 14; index++) canvas.rect(700 + index * 9, 310 - index * 2, 4, 10 + index * 3, accent2, 0.18);
  } else if (pattern === "legend") {
    const stripe = [accent, accent2, palette.text] as const;
    for (let index = 0; index < 3; index++) {
      for (let x = 0; x < canvas.width; x++) {
        const y = Math.round(20 + index * 46 + (x * 0.18) % 120);
        canvas.rect(x, y, 1, 2, stripe[index]!, 0.16);
      }
    }
    canvas.circle(880, 70, 78, accent, 0.16);
    canvas.ring(880, 70, 78, 3, accent2, 0.35);
    canvas.circle(880, 70, 34, accent2, 0.25);
  }
}

export function renderRankCardBackground(design: RankCardDesign, progress: number): Uint8Array {
  const palette = {
    bgTop: parseHex(design.palette.bgTop),
    bgBottom: parseHex(design.palette.bgBottom),
    accent: parseHex(design.palette.accent),
    accent2: parseHex(design.palette.accent2),
    text: parseHex(design.palette.text),
    muted: parseHex(design.palette.muted),
    panel: parseHex(design.palette.panel),
    track: parseHex(design.palette.track),
  };
  const canvas = new Canvas(RANK_CARD_WIDTH, RANK_CARD_HEIGHT);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const t = Math.min(1, Math.max(0, y / canvas.height * 0.8 + x / canvas.width * 0.2));
      const color = mix(palette.bgTop, palette.bgBottom, t);
      const index = (y * canvas.width + x) * 3;
      canvas.pixels[index] = color[0];
      canvas.pixels[index + 1] = color[1];
      canvas.pixels[index + 2] = color[2];
    }
  }
  drawPattern(canvas, design, palette);
  // Avatar backdrop/ring.
  canvas.circle(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 12, palette.accent, 0.22);
  canvas.ring(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 12, 4, palette.accent, 0.7);
  // Progress bar.
  canvas.rect(BAR_X - 3, BAR_Y - 3, BAR_WIDTH + 6, BAR_HEIGHT + 6, palette.panel, 0.9);
  canvas.rect(BAR_X, BAR_Y, BAR_WIDTH, BAR_HEIGHT, palette.track, 1);
  const filled = Math.round(BAR_WIDTH * Math.min(1, Math.max(0, progress)));
  if (filled > 0) {
    for (let x = 0; x < filled; x++) {
      const color = mix(palette.accent, palette.accent2, x / Math.max(1, BAR_WIDTH));
      canvas.rect(BAR_X + x, BAR_Y, 1, BAR_HEIGHT, color, 1);
    }
  }
  return new Uint8Array(encodePng(RANK_CARD_WIDTH, RANK_CARD_HEIGHT, canvas.pixels));
}

export type RankCardRenderInput = {
  data: RankCardData;
  displayName: string;
  guildName: string;
  avatarUrl: string;
  lang: Locale;
};

function formatNumber(value: number, lang: Locale): string {
  return new Intl.NumberFormat(lang === "en" ? "en-US" : "ru-RU").format(value);
}

type RankText = (key: "cardHours" | "cardMinutes", vars?: Record<string, string | number>) => string;

function formatVoice(seconds: number, lang: Locale, t: RankText): string {
  if (seconds < 60) return `${seconds} ${lang === "en" ? "s" : "с"}`;
  if (seconds < 3600) return t("cardMinutes", { n: String(Math.floor(seconds / 60)) });
  return t("cardHours", { n: String(Math.floor(seconds / 3600)) });
}

export async function renderRankCard(input: RankCardRenderInput): Promise<Buffer> {
  const design = rankCardDesign(input.data.card) ?? rankCardDesign(DEFAULT_RANK_CARD)!;
  const background = renderRankCardBackground(design, input.data.progress);
  const avatar = input.avatarUrl ? await avatarCache.get(input.avatarUrl) : null;
  const t = trFor(rankTr, input.lang);
  const p = design.palette;
  const name = input.displayName.trim().slice(0, 32) || input.displayName;
  const guild = input.guildName.trim().slice(0, 40);
  const stats = [
    `${t("cardMessages")}: ${formatNumber(input.data.messages, input.lang)}`,
    `${t("cardVoice")}: ${formatVoice(input.data.voiceSeconds, input.lang, t)}`,
    `${t("cardTracks")}: ${formatNumber(input.data.musicTracks, input.lang)}`,
    `${t("cardAchievements")}: ${input.data.unlockedAchievements}/${input.data.totalAchievements}`,
  ].join("  ·  ");
  const xpText = input.data.needed > 0
    ? t("cardXp", { current: formatNumber(input.data.current, input.lang), needed: formatNumber(input.data.needed, input.lang) })
    : `${formatNumber(input.data.xp, input.lang)} XP`;
  const texts: Scene["texts"] = [
    { text: name, x: 330, y: 94, size: 34, color: p.text, weight: 700 },
    ...(guild ? [{ text: guild, x: 330, y: 126, size: 16, color: p.muted }] : []),
    { text: t("cardLevel", { level: String(input.data.level) }), x: 330, y: 184, size: 26, color: p.accent, weight: 700 },
    { text: t("cardRank", { rank: String(input.data.rank) }), x: 540, y: 184, size: 26, color: p.accent2, weight: 700 },
    { text: xpText, x: 330, y: 236, size: 15, color: p.muted },
    { text: stats, x: 330, y: 308, size: 15, color: p.muted },
  ];
  const scene: Scene = {
    width: RANK_CARD_WIDTH,
    height: RANK_CARD_HEIGHT,
    background,
    overlay: { color: "#000000", opacity: 0.02 },
    ...(avatar ? { avatar, avatarEllipse: { cx: AVATAR_CENTER, cy: AVATAR_CENTER, rx: AVATAR_RADIUS, ry: AVATAR_RADIUS } } : {}),
    texts,
    format: "png",
  };
  const renderer = await getWelcomeRenderer();
  return renderer.renderAsync(scene);
}
