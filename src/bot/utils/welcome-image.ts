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
import { createLimiter } from "../../lib/cache.ts";
import { avatarCache } from "../../lib/discord-avatar.ts";
import { projectPath } from "../../lib/paths.ts";
import { WELCOME_PATH_PATTERN } from "../../lib/uploads.ts";

const DATA_ROOT = projectPath("data");
const WELCOME_ROOT = resolve(DATA_ROOT, "uploads/welcome");
const MAX_WELCOME_CONCURRENCY = 2;
const withWelcomeSlot = createLimiter(MAX_WELCOME_CONCURRENCY);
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

export async function welcomeImage(input: { avatar: string; name: string; username?: string; userId?: string; server: string; count: number; serverIcon?: string; backgroundPath?: string | null; config?: unknown }) {
  const config: WelcomeImageConfig = parseImageConfig(input.config);
  const values = welcomeValues(input);
  const title = renderWelcomeTemplate(config.title, values);
  const subtitle = renderWelcomeTemplate(config.subtitle, values);

  return withWelcomeSlot(async () => {
    const background = input.backgroundPath ? await prepareBackground(input.backgroundPath) : null;
    const avatar = input.avatar ? await avatarCache.get(input.avatar) : null;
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
