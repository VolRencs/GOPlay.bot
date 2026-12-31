import { clampNumber } from "./constants.ts";
import { isHexColor } from "./colors.ts";
import { safeJson } from "./json.ts";

export type WelcomeImageConfig = {
  avatarWidth: number;
  avatarHeight: number;
  avatarX: number;
  avatarY: number;
  title: string;
  subtitle: string;
  titleX: number;
  titleY: number;
  subtitleX: number;
  subtitleY: number;
  titleSize: number;
  subtitleSize: number;
  titleColor: string;
  subtitleColor: string;
};

type WelcomeLayout = {
  width: number;
  height: number;
  avatar: { cx: number; cy: number; rx: number; ry: number };
  title: { x: number; y: number; size: number; color: string };
  subtitle: { x: number; y: number; size: number; color: string };
};

export const WELCOME_DESIGN = { width: 900, height: 480 } as const;
export const WELCOME_IMAGE_LIMITS = {
  titleMax: 120,
  subtitleMax: 180,
  titleSize: { min: 12, max: 96 },
  subtitleSize: { min: 10, max: 72 },
} as const;
export const WELCOME_BACKGROUND_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
const AVATAR_SIZE_MIN = 48;
const AVATAR_SIZE_MAX = 420;

export function avatarSizeBounds(ratio: number): { min: number; max: number } {
  return {
    min: Math.max(AVATAR_SIZE_MIN, Math.round(AVATAR_SIZE_MIN * ratio)),
    max: Math.min(AVATAR_SIZE_MAX, Math.round(AVATAR_SIZE_MAX * ratio)),
  };
}

export function clampAvatarSize(width: number, ratio: number): { width: number; height: number } {
  const { min, max } = avatarSizeBounds(ratio);
  const clamped = Math.max(min, Math.min(max, width));
  return { width: clamped, height: Math.round(clamped / ratio) };
}

const defaultImageConfig: WelcomeImageConfig = {
  avatarWidth: 164, avatarHeight: 164, avatarX: 450, avatarY: 175,
  title: "{displayName}", subtitle: "Добро пожаловать на {server}! · Участник #{count}",
  titleX: 450, titleY: 315, subtitleX: 450, subtitleY: 360,
  titleSize: 38, subtitleSize: 22,
  titleColor: "#f8fafc", subtitleColor: "#e2e8f0",
};

const number = (value: unknown, fallback: number, min: number, max: number) => clampNumber(value, fallback, min, max, "round");

const color = (value: unknown, fallback: string) => {
  if (typeof value === "string" && isHexColor(value)) return value;
  return fallback;
};

export function parseImageConfig(value: unknown): WelcomeImageConfig {
  const parsed = typeof value === "string" ? safeJson<unknown>(value, {}) : value;
  const raw = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  return {
    avatarWidth: number(raw.avatarWidth, defaultImageConfig.avatarWidth, AVATAR_SIZE_MIN, AVATAR_SIZE_MAX),
    avatarHeight: number(raw.avatarHeight, defaultImageConfig.avatarHeight, AVATAR_SIZE_MIN, AVATAR_SIZE_MAX),
    avatarX: number(raw.avatarX, defaultImageConfig.avatarX, 0, WELCOME_DESIGN.width),
    avatarY: number(raw.avatarY, defaultImageConfig.avatarY, 0, WELCOME_DESIGN.height),
    title: typeof raw.title === "string" ? raw.title.slice(0, WELCOME_IMAGE_LIMITS.titleMax) : defaultImageConfig.title,
    subtitle: typeof raw.subtitle === "string" ? raw.subtitle.slice(0, WELCOME_IMAGE_LIMITS.subtitleMax) : defaultImageConfig.subtitle,
    titleX: number(raw.titleX, defaultImageConfig.titleX, 0, WELCOME_DESIGN.width),
    titleY: number(raw.titleY, defaultImageConfig.titleY, 0, WELCOME_DESIGN.height),
    subtitleX: number(raw.subtitleX, defaultImageConfig.subtitleX, 0, WELCOME_DESIGN.width),
    subtitleY: number(raw.subtitleY, defaultImageConfig.subtitleY, 0, WELCOME_DESIGN.height),
    titleSize: number(raw.titleSize, defaultImageConfig.titleSize, WELCOME_IMAGE_LIMITS.titleSize.min, WELCOME_IMAGE_LIMITS.titleSize.max),
    subtitleSize: number(raw.subtitleSize, defaultImageConfig.subtitleSize, WELCOME_IMAGE_LIMITS.subtitleSize.min, WELCOME_IMAGE_LIMITS.subtitleSize.max),
    titleColor: color(raw.titleColor, defaultImageConfig.titleColor),
    subtitleColor: color(raw.subtitleColor, defaultImageConfig.subtitleColor),
  };
}

export function welcomeLayout(config: WelcomeImageConfig, width: number, height: number): WelcomeLayout {
  const scaleX = width / WELCOME_DESIGN.width;
  const scaleY = height / WELCOME_DESIGN.height;
  // Sizes follow scaleX (as the SVG preview always has), positions use both
  // axes. This keeps circles circular on non-16:9 backgrounds.
  const avatarWidth = config.avatarWidth * scaleX;
  const avatarHeight = config.avatarHeight * scaleX;
  return {
    width,
    height,
    avatar: {
      cx: config.avatarX * scaleX,
      cy: config.avatarY * scaleY,
      rx: avatarWidth / 2,
      ry: avatarHeight / 2,
    },
    title: {
      x: config.titleX * scaleX,
      y: config.titleY * scaleY,
      size: config.titleSize * scaleX,
      color: config.titleColor,
    },
    subtitle: {
      x: config.subtitleX * scaleX,
      y: config.subtitleY * scaleY,
      size: config.subtitleSize * scaleX,
      color: config.subtitleColor,
    },
  };
}

export function renderWelcomeTemplate(template: string, values: Record<string, string>) {
  return template.replace(/\{(user|username|displayName|server|count|memberCount|userId|userAvatar|serverIcon)\}/g, (token) => values[token.slice(1, -1)] ?? token);
}

export const welcomePreviewValues: Record<string, string> = welcomeValues({
  name: "Новый участник", username: "new_user", userId: "000000000000000000",
  server: "Ваш сервер", count: 123, avatar: "",
  serverIcon: "https://cdn.discordapp.com/embed/avatars/0.png",
});

export function welcomeValues(input: { name: string; username?: string; userId?: string; server: string; count: number; avatar: string; serverIcon?: string }): Record<string, string> {
  return {
    user: input.name, username: input.username ?? input.name, displayName: input.name, server: input.server,
    count: String(input.count), memberCount: String(input.count), userId: input.userId ?? "", userAvatar: input.avatar, serverIcon: input.serverIcon ?? "",
  };
}

const XML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const escapeXml = (value: string) => value.replace(/[&<>"']/g, c => XML_ESCAPES[c]!);

export const MAX_IMAGE_DIMENSION = 2560;
export const MAX_IMAGE_PIXELS = 4_000_000;

export function clampImageSize(width: number, height: number): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const pixelScale = Math.sqrt(MAX_IMAGE_PIXELS / (w * h));
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(w, h), pixelScale);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export function buildWelcomeSvg(input: { backgroundHref?: string | null; backgroundWidth: number; backgroundHeight: number; avatarHref: string; title: string; subtitle: string; config: WelcomeImageConfig }) {
  const layout = welcomeLayout(input.config, input.backgroundWidth, input.backgroundHeight);
  const { avatar, title, subtitle } = layout;
  const bg = input.backgroundHref
    ? `<image href="${escapeXml(input.backgroundHref)}" width="${layout.width}" height="${layout.height}" preserveAspectRatio="xMidYMid slice"/>`
    : `<defs><linearGradient id="g"><stop stop-color="#111827"/><stop offset="1" stop-color="#312e81"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>`;
  const avatarMarkup = `<clipPath id="c"><ellipse cx="${avatar.cx}" cy="${avatar.cy}" rx="${avatar.rx}" ry="${avatar.ry}"/></clipPath>`
    + `<image href="${escapeXml(input.avatarHref)}" x="${avatar.cx - avatar.rx}" y="${avatar.cy - avatar.ry}" width="${avatar.rx * 2}" height="${avatar.ry * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#c)"/>`;
  const titleMarkup = `<text x="${title.x}" y="${title.y}" text-anchor="middle" fill="${escapeXml(title.color)}" font-family="Onest, sans-serif" font-size="${title.size}" font-weight="700">${escapeXml(input.title)}</text>`;
  const subtitleMarkup = `<text x="${subtitle.x}" y="${subtitle.y}" text-anchor="middle" fill="${escapeXml(subtitle.color)}" font-family="Onest, sans-serif" font-size="${subtitle.size}">${escapeXml(input.subtitle)}</text>`;
  return `<svg viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}" xmlns="http://www.w3.org/2000/svg">`
    + `<rect width="100%" height="100%" fill="#111827"/>${bg}`
    + `<rect width="100%" height="100%" fill="#000" opacity=".25"/>`
    + avatarMarkup + titleMarkup + subtitleMarkup
    + `</svg>`;
}
