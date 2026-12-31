import { isLightRankCard, rankCardSpectrum, type RankCardDesign, type RankCardPalette } from "./designs.ts";
import { hexToColorNumber } from "../colors.ts";

export const RANK_CARD_WIDTH = 1000;
export const RANK_CARD_HEIGHT = 340;
export const RANK_RENDER_SCALE = 2;
const CONTENT_X = 332;
const CONTENT_CENTER = CONTENT_X + 300;
export const RANK_LEVEL_X = CONTENT_CENTER - 150;
export const RANK_RANK_X = CONTENT_CENTER + 150;
export const RANK_TEXT_CENTER_X = CONTENT_CENTER;
export const RANK_BAR_WIDTH = 600;
const BAR_X = CONTENT_X;
const BAR_Y = 252;
const BAR_HEIGHT = 18;
export const RANK_AVATAR_CENTER = 150;
export const RANK_AVATAR_RADIUS = 76;

type RGB = [number, number, number];

function parseHex(hex: string): RGB {
  const value = hexToColorNumber(hex);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function mix(left: RGB, right: RGB, t: number): RGB {
  const clamped = Math.min(1, Math.max(0, t));
  return [
    Math.round(left[0] + (right[0] - left[0]) * clamped),
    Math.round(left[1] + (right[1] - left[1]) * clamped),
    Math.round(left[2] + (right[2] - left[2]) * clamped),
  ];
}

export class RankCanvas {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly pixels: Uint8Array;
  constructor(width: number, height: number, scale = 1) {
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.pixelWidth = Math.round(width * scale);
    this.pixelHeight = Math.round(height * scale);
    this.pixels = new Uint8Array(this.pixelWidth * this.pixelHeight * 3);
  }

  blend(x: number, y: number, color: RGB, alpha = 1): void {
    if (x < 0 || y < 0 || x >= this.pixelWidth || y >= this.pixelHeight || alpha <= 0) return;
    const index = (y * this.pixelWidth + x) * 3;
    const a = Math.min(1, alpha);
    this.pixels[index] = Math.round(this.pixels[index]! * (1 - a) + color[0] * a);
    this.pixels[index + 1] = Math.round(this.pixels[index + 1]! * (1 - a) + color[1] * a);
    this.pixels[index + 2] = Math.round(this.pixels[index + 2]! * (1 - a) + color[2] * a);
  }

  private fillPixels(x0: number, y0: number, x1: number, y1: number, color: RGB, alpha = 1): void {
    for (let py = Math.max(0, y0); py < Math.min(this.pixelHeight, y1); py++) {
      for (let px = Math.max(0, x0); px < Math.min(this.pixelWidth, x1); px++) this.blend(px, py, color, alpha);
    }
  }

  rect(x: number, y: number, width: number, height: number, color: RGB, alpha = 1): void {
    const s = this.scale;
    this.fillPixels(Math.round(x * s), Math.round(y * s), Math.round((x + width) * s), Math.round((y + height) * s), color, alpha);
  }

  roundedRect(x: number, y: number, width: number, height: number, radius: number, color: RGB, alpha = 1): void {
    if (width <= 0 || height <= 0) return;
    const s = this.scale;
    const X = x * s;
    const Y = y * s;
    const W = width * s;
    const H = height * s;
    const r = Math.min(radius * s, W / 2, H / 2);
    const top = Math.round(Y);
    const bottom = Math.round(Y + H);
    for (let py = Math.max(0, top); py < Math.min(this.pixelHeight, bottom); py++) {
      const centerY = py + 0.5;
      let inset = 0;
      if (centerY < Y + r) {
        const dy = Y + r - centerY;
        inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
      } else if (centerY > Y + H - r) {
        const dy = centerY - (Y + H - r);
        inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
      }
      const left = Math.round(X + inset);
      const right = Math.round(X + W - inset);
      if (right > left) this.fillPixels(left, py, right, py + 1, color, alpha);
    }
  }

  frame(x: number, y: number, width: number, height: number, thickness: number, color: RGB, alpha = 1): void {
    this.rect(x, y, width, thickness, color, alpha);
    this.rect(x, y + height - thickness, width, thickness, color, alpha);
    this.rect(x, y + thickness, thickness, height - thickness * 2, color, alpha);
    this.rect(x + width - thickness, y + thickness, thickness, height - thickness * 2, color, alpha);
  }

  line(x1: number, y1: number, x2: number, y2: number, thickness: number, color: RGB, alpha = 1): void {
    const s = this.scale;
    const sx1 = x1 * s;
    const sy1 = y1 * s;
    const sx2 = x2 * s;
    const sy2 = y2 * s;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(sx2 - sx1), Math.abs(sy2 - sy1))));
    const half = Math.max(0, Math.floor(thickness * s / 2));
    for (let index = 0; index <= steps; index++) {
      const px = Math.round(sx1 + (sx2 - sx1) * index / steps);
      const py = Math.round(sy1 + (sy2 - sy1) * index / steps);
      if (half === 0) { this.blend(px, py, color, alpha); continue; }
      for (let oy = -half; oy <= half; oy++) {
        for (let ox = -half; ox <= half; ox++) this.blend(px + ox, py + oy, color, alpha);
      }
    }
  }

  polygon(points: readonly { x: number; y: number }[], color: RGB, alpha = 1): void {
    if (points.length < 3) return;
    const s = this.scale;
    const scaled = points.map(point => ({ x: point.x * s, y: point.y * s }));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const point of scaled) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(this.pixelWidth - 1, Math.ceil(maxX));
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.pixelHeight - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let inside = false;
        for (let i = 0, j = scaled.length - 1; i < scaled.length; j = i++) {
          const a = scaled[i]!;
          const b = scaled[j]!;
          const intersects = (a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x;
          if (intersects) inside = !inside;
        }
        if (inside) this.blend(x, y, color, alpha);
      }
    }
  }

  circle(cx: number, cy: number, radius: number, color: RGB, alpha = 1): void {
    const s = this.scale;
    const X = cx * s;
    const Y = cy * s;
    const R = radius * s;
    const r2 = R * R;
    for (let y = Math.max(0, Math.floor(Y - R)); y <= Math.min(this.pixelHeight - 1, Math.ceil(Y + R)); y++) {
      for (let x = Math.max(0, Math.floor(X - R)); x <= Math.min(this.pixelWidth - 1, Math.ceil(X + R)); x++) {
        const dx = x - X;
        const dy = y - Y;
        if (dx * dx + dy * dy <= r2) this.blend(x, y, color, alpha);
      }
    }
  }

  ring(cx: number, cy: number, radius: number, thickness: number, color: RGB, alpha = 1): void {
    const s = this.scale;
    const X = cx * s;
    const Y = cy * s;
    const R = radius * s;
    const T = thickness * s;
    const outer = R * R;
    const inner = Math.max(0, R - T) ** 2;
    for (let y = Math.max(0, Math.floor(Y - R)); y <= Math.min(this.pixelHeight - 1, Math.ceil(Y + R)); y++) {
      for (let x = Math.max(0, Math.floor(X - R)); x <= Math.min(this.pixelWidth - 1, Math.ceil(X + R)); x++) {
        const dx = x - X;
        const dy = y - Y;
        const d = dx * dx + dy * dy;
        if (d <= outer && d >= inner) this.blend(x, y, color, alpha);
      }
    }
  }
  toRgba(): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(new ArrayBuffer(this.pixelWidth * this.pixelHeight * 4));
    for (let source = 0, target = 0; source < this.pixels.length; source += 3, target += 4) {
      out[target] = this.pixels[source]!;
      out[target + 1] = this.pixels[source + 1]!;
      out[target + 2] = this.pixels[source + 2]!;
      out[target + 3] = 255;
    }
    return out;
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

function drawStar(canvas: RankCanvas, cx: number, cy: number, radius: number, color: RGB, alpha = 1): void {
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

function drawChatBubble(canvas: RankCanvas, x: number, y: number, width: number, height: number, fill: RGB, line: RGB, alpha: number): void {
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

function drawCrown(canvas: RankCanvas, cx: number, baseY: number, scale: number, primary: RGB, secondary: RGB, alpha: number): void {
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

function drawSeal(canvas: RankCanvas, cx: number, cy: number, radius: number, primary: RGB, secondary: RGB): void {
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

function drawPattern(canvas: RankCanvas, design: RankCardDesign, palette: PaletteRGB, spectrum: readonly RGB[]): void {
  const { accent, accent2, text } = palette;
  const panel = palette.panel;
  const pattern = design.pattern;

  if (pattern === "minimal") {
    if (isLightRankCard(design)) {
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
    canvas.ring(RANK_AVATAR_CENTER, RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS + 30, 2, accent, 0.16);
    canvas.ring(RANK_AVATAR_CENTER, RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS + 46, 1, accent2, 0.11);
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
    for (let index = 0; index < 68; index++) {
      const x = Math.floor(600 + rand() * 390);
      const y = Math.floor(52 + rand() * 266);
      const size = 3 + Math.floor(rand() * 4);
      const color = index % 3 === 0 ? text : index % 2 === 0 ? accent : accent2;
      if (index % 4 === 0) {
        canvas.polygon([{ x, y: y - size }, { x: x + size, y }, { x, y: y + size }, { x: x - size, y }], color, 0.34);
      } else {
        canvas.roundedRect(x, y, size * 1.5, size, 1, color, 0.32);
      }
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

  // Legend: soft iridescent diagonal bands covering the whole card, prism shards and stars.
  const color = (index: number) => spectrum[index % spectrum.length]!;
  for (let index = 0; index < 9; index++) {
    const offset = index * 128 - 140;
    canvas.polygon([
      { x: offset - 150, y: 0 },
      { x: offset, y: 0 },
      { x: offset + 250, y: canvas.height },
      { x: offset + 120, y: canvas.height },
    ], color(index), 0.065);
  }
  canvas.circle(880, 90, 118, color(0), 0.10);
  canvas.polygon([{ x: 850, y: 8 }, { x: 958, y: 82 }, { x: 870, y: 194 }, { x: 772, y: 88 }], color(0), 0.22);
  canvas.polygon([{ x: 850, y: 8 }, { x: 866, y: 96 }, { x: 772, y: 88 }], color(1), 0.26);
  canvas.polygon([{ x: 958, y: 82 }, { x: 866, y: 96 }, { x: 870, y: 194 }], color(2), 0.22);
  canvas.polygon([{ x: 850, y: 8 }, { x: 958, y: 82 }, { x: 866, y: 96 }], color(4), 0.20);
  canvas.polygon([{ x: 866, y: 96 }, { x: 870, y: 194 }, { x: 772, y: 88 }], color(3), 0.18);
  for (const [x, y, radius, colorIndex] of [
    [748, 42, 9, 1], [942, 52, 12, 4], [812, 218, 7, 2], [954, 210, 8, 0], [688, 246, 5, 3], [790, 144, 5, 4], [926, 132, 6, 2], [706, 126, 4, 0],
  ] as const) {
    drawStar(canvas, x, y, radius, color(colorIndex), 0.7);
  }
  for (let index = 0; index < 16; index++) {
    const rand = seededRandom(7000 + index);
    canvas.circle(640 + Math.floor(rand() * 350), 24 + Math.floor(rand() * 280), 2, color(index), 0.38);
  }
}

function paintRankArtRaw(design: RankCardDesign, scale: number): RankCanvas {
  const palette = parsePalette(design);
  const spectrum = rankCardSpectrum(design).map(parseHex);
  const canvas = new RankCanvas(RANK_CARD_WIDTH, RANK_CARD_HEIGHT, scale);
  for (let y = 0; y < canvas.pixelHeight; y++) {
    for (let x = 0; x < canvas.pixelWidth; x++) {
      const t = Math.min(1, Math.max(0, y / canvas.pixelHeight * 0.8 + x / canvas.pixelWidth * 0.2));
      const color = mix(palette.bgTop, palette.bgBottom, t);
      const index = (y * canvas.pixelWidth + x) * 3;
      canvas.pixels[index] = color[0];
      canvas.pixels[index + 1] = color[1];
      canvas.pixels[index + 2] = color[2];
    }
  }

  drawPattern(canvas, design, palette, spectrum);
  return canvas;
}

function paintRankCardRaw(design: RankCardDesign, progress: number, scale: number): RankCanvas {
  const palette = parsePalette(design);
  const spectrum = rankCardSpectrum(design).map(parseHex);
  const canvas = paintRankArtRaw(design, scale);

  const isBase = design.kind === "base";
  const isLegend = design.kind === "legend";
  const isLight = isLightRankCard(design);

  // Unified glass panel inside the frame, with aligned footer strip.
  canvas.roundedRect(20, 16, 960, 308, 34, palette.accent, isLight ? 0.10 : isBase ? 0.07 : 0.10);
  canvas.roundedRect(23, 19, 954, 302, 31, palette.panel, isLight ? 0.62 : isBase ? 0.32 : 0.25);
  canvas.roundedRect(CONTENT_X - 20, 282, RANK_BAR_WIDTH + 40, 34, 17, palette.panel, isLight ? 0.54 : 0.34);

  // Clean double frame; legend gets a spectrum rim.
  if (isLegend) {
    const colors = spectrum;
    const color = (index: number) => colors[index % colors.length]!;
    canvas.rect(7, 7, canvas.width - 14, 2, color(0), 0.5);
    canvas.rect(7, canvas.height - 9, canvas.width - 14, 2, color(2), 0.5);
    canvas.rect(7, 9, 2, canvas.height - 18, color(1), 0.45);
    canvas.rect(canvas.width - 9, 9, 2, canvas.height - 18, color(3), 0.45);
    canvas.frame(14, 14, canvas.width - 28, canvas.height - 28, 1, palette.accent2, 0.32);
  } else {
    canvas.frame(7, 7, canvas.width - 14, canvas.height - 14, 2, palette.accent, isLight ? 0.2 : isBase ? 0.18 : 0.32);
    if (!isBase) canvas.frame(14, 14, canvas.width - 28, canvas.height - 28, 1, palette.accent2, 0.24);
  }

  // Avatar backdrop and ring.
  if (isBase) {
    canvas.circle(RANK_AVATAR_CENTER, RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS + 12, palette.accent, 0.2);
    canvas.ring(RANK_AVATAR_CENTER, RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS + 12, 4, palette.accent, 0.7);
  } else {
    canvas.circle(RANK_AVATAR_CENTER, RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS + 30, palette.accent, 0.10);
    canvas.ring(RANK_AVATAR_CENTER, RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS + 26, 2, spectrum[0]!, 0.45);
    canvas.ring(RANK_AVATAR_CENTER, RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS + 15, 4, palette.accent, 0.78);
    canvas.ring(RANK_AVATAR_CENTER, RANK_AVATAR_CENTER, RANK_AVATAR_RADIUS + 9, 1, palette.accent2, 0.35);
  }

  // Progress bar with glow and endpoint marker.
  canvas.roundedRect(BAR_X - 5, BAR_Y - 5, RANK_BAR_WIDTH + 10, BAR_HEIGHT + 10, 12, palette.panel, 0.92);
  canvas.roundedRect(BAR_X, BAR_Y, RANK_BAR_WIDTH, BAR_HEIGHT, 9, palette.track, 1);
  const filled = Math.round(RANK_BAR_WIDTH * Math.min(1, Math.max(0, progress)));
  if (filled > 0) {
    const fillRadius = Math.min(9, filled / 2);
    for (let x = 0; x < filled; x++) {
      const color = mix(palette.accent, palette.accent2, x / Math.max(1, RANK_BAR_WIDTH));
      const left = x + 0.5;
      const right = filled - x - 0.5;
      let inset = 0;
      if (left < fillRadius) {
        const dx = fillRadius - left;
        inset = Math.max(inset, fillRadius - Math.sqrt(Math.max(0, fillRadius * fillRadius - dx * dx)));
      }
      if (right < fillRadius) {
        const dx = fillRadius - right;
        inset = Math.max(inset, fillRadius - Math.sqrt(Math.max(0, fillRadius * fillRadius - dx * dx)));
      }
      const top = Math.round(BAR_Y + inset);
      const bottom = Math.round(BAR_Y + BAR_HEIGHT - inset);
      if (bottom > top) canvas.rect(BAR_X + x, top, 1, bottom - top, color, 1);
    }
    if (filled > 24) canvas.rect(BAR_X + 12, BAR_Y + 3, filled - 24, 2, palette.text, 0.2);
    if (filled < RANK_BAR_WIDTH) {
      canvas.circle(BAR_X + filled, BAR_Y + BAR_HEIGHT / 2, 8, palette.accent2, 0.42);
      canvas.circle(BAR_X + filled, BAR_Y + BAR_HEIGHT / 2, 4, palette.text, 0.82);
    }
  }
  return canvas;
}

export function downsampleRankCanvas(canvas: RankCanvas, factor: number): RankCanvas {
  if (factor <= 1) return canvas;
  const out = new RankCanvas(canvas.width, canvas.height, canvas.scale / factor);
  const area = factor * factor;
  for (let y = 0; y < out.pixelHeight; y++) {
    for (let x = 0; x < out.pixelWidth; x++) {
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let sy = 0; sy < factor; sy++) {
        const row = (y * factor + sy) * canvas.pixelWidth;
        for (let sx = 0; sx < factor; sx++) {
          const index = (row + x * factor + sx) * 3;
          red += canvas.pixels[index]!;
          green += canvas.pixels[index + 1]!;
          blue += canvas.pixels[index + 2]!;
        }
      }
      const target = (y * out.pixelWidth + x) * 3;
      out.pixels[target] = Math.round(red / area);
      out.pixels[target + 1] = Math.round(green / area);
      out.pixels[target + 2] = Math.round(blue / area);
    }
  }
  return out;
}

export function paintRankArt(design: RankCardDesign, scale: number, supersample = 1): RankCanvas {
  const canvas = paintRankArtRaw(design, scale * supersample);
  return supersample > 1 ? downsampleRankCanvas(canvas, supersample) : canvas;
}

export function paintRankCard(design: RankCardDesign, progress: number, scale: number, supersample = 1): RankCanvas {
  const canvas = paintRankCardRaw(design, progress, scale * supersample);
  return supersample > 1 ? downsampleRankCanvas(canvas, supersample) : canvas;
}
