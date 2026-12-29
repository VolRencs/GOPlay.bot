import type { Scene } from "welcome-render";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  parseImageConfig,
  renderWelcomeTemplate,
  welcomeLayout,
  welcomeValues,
  WELCOME_DESIGN,
  type WelcomeImageConfig,
} from "../../lib/welcome.ts";
import { getWelcomeRenderer, probeWelcomeImage } from "../../lib/welcome-render.ts";
import { logger } from "../../lib/logger.ts";
import { createLimiter, ttlCacheAsync } from "../../lib/cache.ts";
import { MAX_UPLOAD_BYTES } from "../../lib/constants.ts";
import { projectPath, WELCOME_PATH_PATTERN } from "../../lib/uploads.ts";

const DATA_ROOT = projectPath("data");
const WELCOME_ROOT = resolve(DATA_ROOT, "uploads/welcome");
const MAX_WELCOME_CONCURRENCY = 2;
const withWelcomeSlot = createLimiter(MAX_WELCOME_CONCURRENCY);
const AVATAR_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const AVATAR_CACHE_TTL_MS = 60_000;
const PREPARED_CACHE_MAX = 8;

type PreparedBackground = { data: Buffer; width: number; height: number };
const preparedCache = new Map<string, PreparedBackground>();

function backgroundPath(path: string): string {
  const candidate = resolve(DATA_ROOT, "." + path);
  if (!WELCOME_PATH_PATTERN.test(path) || !candidate.startsWith(WELCOME_ROOT + "/")) {
    throw new Error(`invalid welcome background path: ${path}`);
  }
  return candidate;
}

async function prepareBackground(path: string): Promise<PreparedBackground> {
  const file = backgroundPath(path);
  const cached = preparedCache.get(file);
  if (cached) return cached;
  const data = await readFile(file).catch((error: unknown) => {
    logger.warn("[WELCOME] Не удалось прочитать фон", file, error);
    throw error;
  });
  const info = await probeWelcomeImage(data);
  const background = { data, width: info.width, height: info.height };
  preparedCache.set(file, background);
  while (preparedCache.size > PREPARED_CACHE_MAX) {
    const oldest = preparedCache.keys().next().value;
    if (oldest === undefined) break;
    preparedCache.delete(oldest);
  }
  return background;
}

const avatarCache = ttlCacheAsync<string, Buffer | null>(async (url) => {
  const parsed = URL.parse(url);
  if (!parsed || parsed.protocol !== "https:" || !AVATAR_HOSTS.has(parsed.hostname.toLowerCase())) {
    logger.warn("[WELCOME] Недопустимый URL аватара", url);
    return null;
  }
  try {
    const response = await fetch(parsed, { signal: AbortSignal.timeout(5000), redirect: "error" });
    const cancel = () => { void response.body?.cancel().catch(() => null); };
    if (!response.ok) {
      cancel();
      logger.warn("[WELCOME] Не удалось загрузить аватар", url, response.status);
      return null;
    }
    const type = response.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) {
      cancel();
      logger.warn("[WELCOME] Аватар вернул не изображение", url, type);
      return null;
    }
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_UPLOAD_BYTES) {
      cancel();
      logger.warn("[WELCOME] Аватар больше лимита", url, length);
      return null;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_UPLOAD_BYTES) {
      logger.warn("[WELCOME] Аватар больше лимита", url, bytes.length);
      return null;
    }
    return bytes;
  } catch (error) {
    logger.warn("[WELCOME] Не удалось загрузить аватар", url, error);
    return null;
  }
}, AVATAR_CACHE_TTL_MS, 50);

function avatarBuffer(url: string): Promise<Buffer | null> {
  return url ? avatarCache.get(url) : Promise.resolve(null);
}

export async function welcomeImage(input: { avatar: string; name: string; username?: string; userId?: string; server: string; count: number; serverIcon?: string; backgroundPath?: string | null; config?: unknown }) {
  const config: WelcomeImageConfig = parseImageConfig(input.config);
  const values = welcomeValues(input);
  const title = renderWelcomeTemplate(config.title, values);
  const subtitle = renderWelcomeTemplate(config.subtitle, values);

  return withWelcomeSlot(async () => {
    const background = input.backgroundPath ? await prepareBackground(input.backgroundPath) : null;
    const avatar = await avatarBuffer(input.avatar);
    const size = background ? { width: background.width, height: background.height } : WELCOME_DESIGN;
    const layout = welcomeLayout(config, size.width, size.height);
    const jpeg = size.width * size.height > 1_500_000;
    const scene: Scene = {
      width: size.width,
      height: size.height,
      ...(background ? { background: background.data, strictBackground: true } : {}),
      overlay: { color: "#000000", opacity: 0.25 },
      ...(avatar ? { avatar, avatarEllipse: layout.avatar } : {}),
      texts: [
        { text: title, x: layout.title.x, y: layout.title.y, size: layout.title.size, color: layout.title.color, weight: 700 },
        { text: subtitle, x: layout.subtitle.x, y: layout.subtitle.y, size: layout.subtitle.size, color: layout.subtitle.color },
      ],
      format: jpeg ? "jpeg" : "png",
      ...(jpeg ? { quality: 90 } : {}),
    };
    const renderer = await getWelcomeRenderer();
    return renderer.renderAsync(scene);
  });
}
