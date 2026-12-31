import { existsSync } from "node:fs";
import { join } from "node:path";
import { MAX_IMAGE_DIMENSION, MAX_IMAGE_PIXELS } from "./welcome.ts";
import type {
  ImageInfo,
  NormalizeImageOptions,
  NormalizedImage,
  WelcomeRenderer,
} from "welcome-render";

import { projectPath } from "./paths.ts";

const sourceFontDir = projectPath("static", "fonts");
const builtFontDir = projectPath("build", "client", "fonts");
const fontDir = existsSync(join(sourceFontDir, "Onest-Regular.ttf")) ? sourceFontDir : builtFontDir;
const regularFont = join(fontDir, "Onest-Regular.ttf");
const boldFont = join(fontDir, "Onest-Bold.ttf");

let modulePromise: Promise<typeof import("welcome-render")> | undefined;
let rendererPromise: Promise<WelcomeRenderer> | undefined;
let unavailableUntil = 0;
let unavailableError: unknown;

async function welcomeRenderModule(): Promise<typeof import("welcome-render")> {
  modulePromise ??= import("welcome-render").catch((error: unknown) => {
    modulePromise = undefined;
    throw error;
  });
  return modulePromise;
}

export function getWelcomeRenderer(): Promise<WelcomeRenderer> {
  if (rendererPromise) return rendererPromise;
  if (Date.now() < unavailableUntil) {
    return Promise.reject(unavailableError ?? new Error("welcome-render is unavailable"));
  }
  if (!existsSync(regularFont)) {
    unavailableUntil = Date.now() + 60_000;
    unavailableError = new Error(`welcome font is missing: ${regularFont}`);
    return Promise.reject(unavailableError);
  }
  rendererPromise = welcomeRenderModule()
    .then(({ WelcomeRenderer }) =>
      WelcomeRenderer.fromFiles({
        regular: regularFont,
        ...(existsSync(boldFont) ? { bold: boldFont } : {}),
        systemFonts: true,
        cacheBytes: 32 * 1024 * 1024,
        outputCacheBytes: 32 * 1024 * 1024,
        avatarCacheBytes: 16 * 1024 * 1024,
        maxDimension: MAX_IMAGE_DIMENSION,
        maxPixels: MAX_IMAGE_PIXELS,
      }),
    )
    .catch((error: unknown) => {
      rendererPromise = undefined;
      unavailableUntil = Date.now() + 60_000;
      unavailableError = error;
      throw error;
    });
  return rendererPromise;
}

export function isWelcomeRenderUnavailable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code === "NATIVE_LOAD" || code === "ERR_DLOPEN_FAILED" || code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND") return true;
  const message = error instanceof Error ? error.message : "";
  return /welcome-render|cannot open shared object|failed to load native/i.test(message);
}

export async function normalizeWelcomeImage(
  data: Uint8Array,
  options: NormalizeImageOptions,
): Promise<NormalizedImage> {
  const { normalizeImage } = await welcomeRenderModule();
  return normalizeImage(data, options);
}

export async function probeWelcomeImage(data: Uint8Array): Promise<ImageInfo> {
  const { probeImage } = await welcomeRenderModule();
  return probeImage(data);
}
