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

  roundedRect(x: number, y: number, width: number, height: number, radius: number, color: RGB, alpha = 1): void {
    if (width <= 0 || height <= 0) return;
    const r = Math.min(radius, width / 2, height / 2);
    const top = Math.round(y);
    const bottom = Math.round(y + height);
    for (let py = Math.max(0, top); py < Math.min(this.height, bottom); py++) {
      const centerY = py + 0.5;
      let inset = 0;
      if (centerY < y + r) {
        const dy = y + r - centerY;
        inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
      } else if (centerY > y + height - r) {
        const dy = centerY - (y + height - r);
        inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
      }
      const left = Math.round(x + inset);
      const right = Math.round(x + width - inset);
      if (right > left) this.rect(left, py, right - left, 1, color, alpha);
    }
  }

  frame(x: number, y: number, width: number, height: number, thickness: number, color: RGB, alpha = 1): void {
    this.rect(x, y, width, thickness, color, alpha);
    this.rect(x, y + height - thickness, width, thickness, color, alpha);
    this.rect(x, y + thickness, thickness, height - thickness * 2, color, alpha);
    this.rect(x + width - thickness, y + thickness, thickness, height - thickness * 2, color, alpha);
  }

  line(x1: number, y1: number, x2: number, y2: number, thickness: number, color: RGB, alpha = 1): void {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))));
    const half = Math.max(0, Math.floor(thickness / 2));
    for (let index = 0; index <= steps; index++) {
      const px = Math.round(x1 + (x2 - x1) * index / steps);
      const py = Math.round(y1 + (y2 - y1) * index / steps);
      if (half === 0) { this.blend(px, py, color, alpha); continue; }
      for (let oy = -half; oy <= half; oy++) {
        for (let ox = -half; ox <= half; ox++) this.blend(px + ox, py + oy, color, alpha);
      }
    }
  }

  polygon(points: readonly { x: number; y: number }[], color: RGB, alpha = 1): void {
    if (points.length < 3) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const point of points) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(this.width - 1, Math.ceil(maxX));
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.height - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const a = points[i]!;
          const b = points[j]!;
          const intersects = (a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x;
          if (intersects) inside = !inside;
        }
        if (inside) this.blend(x, y, color, alpha);
      }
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

type PaletteRGB = Record<keyof RankCardPalette, RGB>;

function parsePalette(design: RankCardDesign): PaletteRGB {
  return {
    bgTop: parseHex(design.palette.bgTop),
    bgBottom: parseHex(design.palette.bgBottom),
    accent: parseHex(design.palette.accent),
    accent2: parseHex(design.palette.accent2),
    text: parseHex(design.palette.text),
    muted: parseHex(design.palette.muted),
    panel: parseHex(design.palette.panel),
    track: parseHex(design.palette.track),
  };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function drawStar(canvas: Canvas, cx: number, cy: number, radius: number, color: RGB, alpha = 1): void {
  const inner = radius * 0.24;
  canvas.polygon([
    { x: cx, y: cy - radius },
    { x: cx + inner, y: cy - inner },
    { x: cx + radius, y: cy },
    { x: cx + inner, y: cy + inner },
    { x: cx, y: cy + radius },
    { x: cx - inner, y: cy + inner },
    { x: cx - radius, y: cy },
    { x: cx - inner, y: cy - inner },
  ], color, alpha);
}

function drawChatBubble(canvas: Canvas, x: number, y: number, width: number, height: number, fill: RGB, line: RGB, alpha: number): void {
  const radius = Math.min(18, height / 2);
  canvas.roundedRect(x, y, width, height, radius, fill, alpha);
  canvas.polygon([
    { x: x + 18, y: y + height - 1 },
    { x: x + 18, y: y + height + 12 },
    { x: x + 36, y: y + height - 1 },
  ], fill, alpha);
  canvas.roundedRect(x + 16, y + height * 0.34, width * 0.46, 4, 2, line, 0.5);
  canvas.roundedRect(x + 16, y + height * 0.58, width * 0.28, 4, 2, line, 0.35);
}

function drawCrown(canvas: Canvas, cx: number, baseY: number, scale: number, primary: RGB, secondary: RGB, alpha: number): void {
  const s = scale;
  canvas.polygon([
    { x: cx - 60 * s, y: baseY - 18 * s },
    { x: cx - 66 * s, y: baseY - 74 * s },
    { x: cx - 30 * s, y: baseY - 46 * s },
    { x: cx, y: baseY - 92 * s },
    { x: cx + 30 * s, y: baseY - 46 * s },
    { x: cx + 66 * s, y: baseY - 74 * s },
    { x: cx + 60 * s, y: baseY - 18 * s },
  ], primary, alpha);
  canvas.roundedRect(cx - 62 * s, baseY - 18 * s, 124 * s, 20 * s, 6 * s, primary, Math.min(1, alpha + 0.08));
  canvas.circle(cx, baseY - 92 * s, 6 * s, secondary, 0.75);
  canvas.circle(cx - 66 * s, baseY - 74 * s, 5 * s, secondary, 0.65);
  canvas.circle(cx + 66 * s, baseY - 74 * s, 5 * s, secondary, 0.65);
  canvas.circle(cx, baseY - 8 * s, 7 * s, secondary, 0.65);
  canvas.rect(cx - 40 * s, baseY - 58 * s, 6 * s, 14 * s, secondary, 0.35);
  canvas.rect(cx + 34 * s, baseY - 58 * s, 6 * s, 14 * s, secondary, 0.35);
}

function drawSeal(canvas: Canvas, cx: number, cy: number, radius: number, primary: RGB, secondary: RGB): void {
  canvas.circle(cx, cy, radius + 12, primary, 0.08);
  canvas.circle(cx, cy, radius, primary, 0.18);
  canvas.ring(cx, cy, radius, 5, primary, 0.5);
  canvas.ring(cx, cy, radius - 10, 2, secondary, 0.55);
  for (let index = 0; index < 16; index++) {
    const angle = index / 16 * Math.PI * 2;
    canvas.circle(cx + Math.cos(angle) * (radius + 5), cy + Math.sin(angle) * (radius + 5), 4, secondary, 0.3);
  }
  // Scales of justice.
  canvas.rect(cx - 2, cy - 30, 4, 66, secondary, 0.62);
  canvas.rect(cx - 30, cy - 14, 60, 3, secondary, 0.62);
  canvas.circle(cx, cy - 30, 5, secondary, 0.72);
  canvas.line(cx - 28, cy - 12, cx - 34, cy + 2, 2, secondary, 0.45);
  canvas.line(cx + 28, cy - 12, cx + 34, cy + 2, 2, secondary, 0.45);
  canvas.circle(cx - 39, cy + 6, 12, secondary, 0.24);
  canvas.ring(cx - 39, cy + 6, 12, 2, secondary, 0.55);
  canvas.circle(cx + 39, cy + 6, 12, secondary, 0.24);
  canvas.ring(cx + 39, cy + 6, 12, 2, secondary, 0.55);
  canvas.roundedRect(cx - 24, cy + 36, 48, 6, 3, secondary, 0.5);
}

function drawCornerBrackets(canvas: Canvas, inset: number, length: number, thickness: number, color: RGB, alpha: number): void {
  const w = canvas.width;
  const h = canvas.height;
  canvas.rect(inset, inset, length, thickness, color, alpha);
  canvas.rect(inset, inset, thickness, length, color, alpha);
  canvas.rect(w - inset - length, inset, length, thickness, color, alpha);
  canvas.rect(w - inset - thickness, inset, thickness, length, color, alpha);
  canvas.rect(inset, h - inset - thickness, length, thickness, color, alpha);
  canvas.rect(inset, h - inset - length, thickness, length, color, alpha);
  canvas.rect(w - inset - length, h - inset - thickness, length, thickness, color, alpha);
  canvas.rect(w - inset - thickness, h - inset - length, thickness, length, color, alpha);
}

function drawPattern(canvas: Canvas, design: RankCardDesign, palette: PaletteRGB, spectrum: readonly RGB[]): void {
  const { accent, accent2, text } = palette;
  const panel = palette.panel;
  const pattern = design.pattern;

  if (pattern === "minimal") {
    if (design.id === "light") {
      canvas.polygon([{ x: 520, y: 0 }, { x: 720, y: 0 }, { x: 1000, y: 250 }, { x: 800, y: canvas.height }], accent, 0.08);
      canvas.polygon([{ x: 700, y: 0 }, { x: 800, y: 0 }, { x: 1000, y: 150 }, { x: 900, y: canvas.height }], accent2, 0.07);
      canvas.circle(850, 35, 160, accent, 0.10);
      canvas.circle(80, 330, 140, accent2, 0.09);
      canvas.ring(920, 270, 120, 2, accent2, 0.13);
      canvas.ring(780, 40, 90, 2, accent, 0.12);
      for (let index = 0; index < 14; index++) {
        const rand = seededRandom(5100 + index);
        canvas.circle(620 + Math.floor(rand() * 350), 20 + Math.floor(rand() * 280), 2, index % 2 ? accent : accent2, 0.25);
      }
    } else {
      for (let x = 0; x < canvas.width; x += 56) canvas.rect(x, 0, 1, canvas.height, accent, 0.055);
      for (let y = 0; y < canvas.height; y += 56) canvas.rect(0, y, canvas.width, 1, accent2, 0.045);
      canvas.circle(880, 45, 185, accent, 0.14);
      canvas.circle(60, 320, 155, accent2, 0.10);
      canvas.ring(888, 80, 125, 2, accent2, 0.10);
    }
    return;
  }

  if (pattern === "waves") {
    for (let line = 0; line < 4; line++) {
      for (let x = 0; x < canvas.width; x++) {
        const y = Math.round(182 + line * 34 + Math.sin(x / 88 + line * 0.9) * 18);
        canvas.rect(x, y, 1, 2, line % 2 ? accent2 : accent, 0.14);
      }
    }
    drawChatBubble(canvas, 690, 42, 212, 58, accent, text, 0.26);
    drawChatBubble(canvas, 760, 124, 170, 50, accent2, text, 0.28);
    drawChatBubble(canvas, 668, 194, 142, 42, accent, text, 0.20);
    for (let index = 0; index < 3; index++) canvas.circle(646 + index * 16, 118, 4, accent2, 0.42);
    canvas.circle(940, 214, 10, accent2, 0.18);
    canvas.circle(916, 242, 5, accent, 0.35);
    return;
  }

  if (pattern === "bars") {
    canvas.ring(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 30, 2, accent, 0.16);
    canvas.ring(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 46, 1, accent2, 0.11);
    for (let index = 0; index < 16; index++) {
      const height = 34 + Math.round(Math.abs(Math.sin(index * 1.18 + 0.45)) * 112);
      canvas.roundedRect(650 + index * 19, 232 - height, 10, height, 5, index % 2 ? accent2 : accent, 0.32);
    }
    for (let index = 0; index < 7; index++) canvas.circle(640, 86 + index * 22, 3, accent2, 0.22 + (index % 3) * 0.08);
    canvas.rect(634, 60, 2, 170, accent, 0.24);
    return;
  }

  if (pattern === "crown") {
    for (let index = 0; index < 12; index++) {
      const angle = -0.35 + index * 0.21;
      canvas.line(884, 46, 884 + Math.cos(angle) * 250, 46 + Math.sin(angle) * 250, 2, index % 2 ? accent2 : accent, 0.065);
    }
    canvas.circle(866, 96, 108, accent, 0.10);
    canvas.ring(866, 96, 108, 2, accent2, 0.22);
    drawCrown(canvas, 866, 140, 0.92, accent, accent2, 0.5);
    for (const x of [968, 976, 984]) canvas.rect(x, 26, 1, 288, accent2, 0.19);
    canvas.polygon([{ x: 940, y: 24 }, { x: 949, y: 34 }, { x: 940, y: 44 }, { x: 931, y: 34 }], accent2, 0.45);
    return;
  }

  if (pattern === "confetti") {
    for (let index = 0; index < 11; index++) canvas.line(980, 12, 560 + index * 44, 332, 1, index % 2 ? accent : accent2, 0.055);
    canvas.circle(946, 42, 92, accent, 0.10);
    canvas.circle(610, 300, 120, accent2, 0.08);
    // Bunting across the upper right.
    let previous: { x: number; y: number } | null = null;
    for (let x = 596; x <= 982; x += 35) {
      const y = 22 + Math.round(Math.sin((x - 596) / 74) * 18);
      const point = { x, y };
      if (previous) canvas.line(previous.x, previous.y, point.x, point.y, 2, accent, 0.3);
      const color = [accent, accent2, text][(x / 35 | 0) % 3]!;
      canvas.polygon([{ x, y }, { x: x + 28, y: y + 1 }, { x: x + 14, y: y + 23 }], color, 0.32);
      previous = point;
    }
    const rand = seededRandom(24680);
    for (let index = 0; index < 76; index++) {
      const x = Math.floor(560 + rand() * 430);
      const y = Math.floor(48 + rand() * 272);
      const size = 3 + Math.floor(rand() * 5);
      const color = index % 3 === 0 ? text : index % 2 === 0 ? accent : accent2;
      if (index % 4 === 0) {
        canvas.polygon([{ x, y: y - size }, { x: x + size, y }, { x, y: y + size }, { x: x - size, y }], color, 0.36);
      } else {
        canvas.rect(x, y, size, size, color, 0.34);
      }
    }
    for (const x of [640, 760, 930]) {
      for (let y = 126; y < 270; y++) canvas.rect(x + Math.round(Math.sin(y / 18) * 10), y, 2, 3, accent2, 0.22);
    }
    return;
  }

  if (pattern === "seal") {
    for (const x of [26, 34, 42]) canvas.rect(x, 0, 2, canvas.height, accent, 0.13);
    for (const x of [958, 966, 974]) canvas.rect(x, 0, 1, canvas.height, accent2, 0.10);
    drawSeal(canvas, 866, 100, 64, accent, accent2);
    canvas.line(796, 248, 940, 248, 2, accent2, 0.2);
    canvas.polygon([{ x: 868, y: 232 }, { x: 876, y: 244 }, { x: 868, y: 256 }, { x: 860, y: 244 }], accent2, 0.35);
    return;
  }

  if (pattern === "vinyl") {
    for (let x = 618; x <= 990; x += 42) canvas.rect(x, 212, 1, 128, accent2, 0.09);
    for (let y = 220; y <= 338; y += 18) canvas.rect(618, y, 372, 1, accent, 0.08);
    canvas.circle(858, 98, 108, accent, 0.09);
    canvas.circle(858, 98, 88, panel, 0.78);
    for (const [radius, thickness, color, alpha] of [[82, 3, accent, 0.35], [72, 2, accent2, 0.26], [62, 3, accent, 0.28], [52, 2, accent2, 0.24], [42, 2, accent, 0.22]] as const) {
      canvas.ring(858, 98, radius, thickness, color, alpha);
    }
    for (let index = 0; index < 15; index++) {
      const angle = -2.55 + index * 0.085;
      canvas.circle(858 + Math.cos(angle) * 76, 98 + Math.sin(angle) * 76, 2, accent2, 0.55);
    }
    canvas.circle(858, 98, 29, accent2, 0.6);
    canvas.ring(858, 98, 29, 2, text, 0.35);
    canvas.circle(858, 98, 6, panel, 0.9);
    for (let index = 0; index < 6; index++) {
      const height = 22 + Math.abs(Math.sin(index * 1.3)) * 48;
      canvas.roundedRect(626 + index * 15, 154 - height, 8, height, 4, index % 2 ? accent2 : accent, 0.26);
    }
    canvas.rect(624, 60, 2, 104, accent, 0.25);
    return;
  }

  // Legend: holographic diagonal bands, prism shards and stars.
  for (let index = 0; index < 5; index++) {
    const offset = index * 74 - 80;
    const color = spectrum[index % spectrum.length]!;
    canvas.polygon([
      { x: offset - 130, y: 0 },
      { x: offset, y: 0 },
      { x: offset + 250, y: canvas.height },
      { x: offset + 120, y: canvas.height },
    ], color, 0.12);
  }
  canvas.circle(880, 90, 118, spectrum[0]!, 0.10);
  canvas.polygon([{ x: 850, y: 8 }, { x: 958, y: 82 }, { x: 870, y: 194 }, { x: 772, y: 88 }], spectrum[0]!, 0.22);
  canvas.polygon([{ x: 850, y: 8 }, { x: 866, y: 96 }, { x: 772, y: 88 }], spectrum[1]!, 0.26);
  canvas.polygon([{ x: 958, y: 82 }, { x: 866, y: 96 }, { x: 870, y: 194 }], spectrum[2]!, 0.22);
  canvas.polygon([{ x: 850, y: 8 }, { x: 958, y: 82 }, { x: 866, y: 96 }], spectrum[4]!, 0.20);
  canvas.polygon([{ x: 866, y: 96 }, { x: 870, y: 194 }, { x: 772, y: 88 }], spectrum[3]!, 0.18);
  for (const [x, y, radius, colorIndex] of [
    [748, 42, 9, 1], [942, 52, 12, 4], [812, 218, 7, 2], [954, 210, 8, 0], [688, 246, 5, 3], [790, 144, 5, 4], [926, 132, 6, 2], [706, 126, 4, 0],
  ] as const) {
    drawStar(canvas, x, y, radius, spectrum[colorIndex % spectrum.length]!, 0.7);
  }
  for (let index = 0; index < 16; index++) {
    const rand = seededRandom(7000 + index);
    canvas.circle(640 + Math.floor(rand() * 350), 24 + Math.floor(rand() * 280), 2, spectrum[index % spectrum.length]!, 0.38);
  }
}

export function renderRankCardBackground(design: RankCardDesign, progress: number): Uint8Array {
  const palette = parsePalette(design);
  const spectrum = design.spectrum?.map(parseHex) ?? [palette.accent, palette.accent2];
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

  drawPattern(canvas, design, palette, spectrum);

  const isBase = design.kind === "base";
  const isLegend = design.kind === "legend";
  const isLight = design.id === "light";

  // Readable content area and stats strip.
  canvas.roundedRect(304, 22, 590, 296, 30, palette.panel, isLight ? 0.72 : isBase ? 0.30 : 0.25);
  canvas.roundedRect(304, 282, 660, 40, 18, palette.panel, isLight ? 0.8 : 0.48);

  // Frames and corner details.
  if (isLegend) {
    const colors = spectrum;
    canvas.rect(7, 7, canvas.width - 14, 2, colors[0]!, 0.55);
    canvas.rect(7, canvas.height - 9, canvas.width - 14, 2, colors[2] ?? colors[0]!, 0.55);
    canvas.rect(7, 9, 2, canvas.height - 18, colors[1] ?? colors[0]!, 0.5);
    canvas.rect(canvas.width - 9, 9, 2, canvas.height - 18, colors[3] ?? colors[1]!, 0.5);
    canvas.frame(15, 15, canvas.width - 30, canvas.height - 30, 1, palette.accent2, 0.35);
    drawCornerBrackets(canvas, 10, 26, 3, palette.text, 0.55);
  } else {
    canvas.frame(6, 6, canvas.width - 12, canvas.height - 12, 2, palette.accent, isLight ? 0.22 : isBase ? 0.2 : 0.34);
    if (!isBase) {
      canvas.frame(14, 14, canvas.width - 28, canvas.height - 28, 1, palette.accent2, 0.30);
      drawCornerBrackets(canvas, 10, 22, 2, palette.accent2, 0.45);
    }
  }
  canvas.roundedRect(330, 18, 96, 4, 2, palette.accent, isBase ? 0.45 : 0.7);

  // Avatar backdrop and ring.
  if (isBase) {
    canvas.circle(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 12, palette.accent, 0.2);
    canvas.ring(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 12, 4, palette.accent, 0.7);
  } else {
    canvas.circle(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 30, palette.accent, 0.10);
    canvas.ring(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 26, 2, spectrum[0]!, 0.45);
    canvas.ring(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 15, 4, palette.accent, 0.78);
    canvas.ring(AVATAR_CENTER, AVATAR_CENTER, AVATAR_RADIUS + 9, 1, palette.accent2, 0.55);
    const bx = AVATAR_CENTER + Math.round(AVATAR_RADIUS * 0.72);
    const by = AVATAR_CENTER + Math.round(AVATAR_RADIUS * 0.72);
    canvas.circle(bx, by, 17, palette.panel, 1);
    canvas.ring(bx, by, 17, 2, palette.accent2, 0.9);
    canvas.polygon([{ x: bx, y: by - 8 }, { x: bx + 7, y: by }, { x: bx, y: by + 8 }, { x: bx - 7, y: by }], palette.accent2, 0.9);
  }

  // Progress bar with glow and endpoint marker.
  canvas.roundedRect(BAR_X - 5, BAR_Y - 5, BAR_WIDTH + 10, BAR_HEIGHT + 10, 12, palette.panel, 0.92);
  canvas.roundedRect(BAR_X, BAR_Y, BAR_WIDTH, BAR_HEIGHT, 9, palette.track, 1);
  const filled = Math.round(BAR_WIDTH * Math.min(1, Math.max(0, progress)));
  if (filled > 0) {
    for (let x = 0; x < filled; x++) {
      const color = mix(palette.accent, palette.accent2, x / Math.max(1, BAR_WIDTH));
      canvas.rect(BAR_X + x, BAR_Y, 1, BAR_HEIGHT, color, 1);
    }
    if (filled > 10) canvas.rect(BAR_X + 4, BAR_Y + 3, filled - 8, 2, palette.text, 0.22);
    if (filled < BAR_WIDTH) {
      canvas.circle(BAR_X + filled, BAR_Y + BAR_HEIGHT / 2, 8, palette.accent2, 0.42);
      canvas.circle(BAR_X + filled, BAR_Y + BAR_HEIGHT / 2, 4, palette.text, 0.82);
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
