import { spawn } from "node:child_process";
import { ttlCacheAsync } from "./cache.ts";
import { logger } from "./logger.ts";
import { MAX_UPLOAD_BYTES } from "./constants.ts";

const AVATAR_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const AVATAR_CACHE_TTL_MS = 60_000;
const FFMPEG = process.env.FFMPEG_PATH?.trim() || "ffmpeg";
function isAnimatedImage(bytes: Uint8Array, contentType: string): boolean {
  if (contentType.toLowerCase().includes("image/gif") || bytes.subarray(0, 4).toHex() === "47494638") return true;
  if (bytes.length >= 12 && bytes.subarray(0, 4).toHex() === "52494646" && bytes.subarray(8, 12).toHex() === "57454250") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes("ANIM");
  }
  return false;
}

function firstFrameToPng(input: Uint8Array): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const chunks: Buffer[] = [];
    const errors: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("ffmpeg avatar timeout"));
    }, 5000);
    timer.unref();
    const finish = (error?: Error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else if (!chunks.length) reject(new Error("ffmpeg returned an empty avatar frame"));
      else resolve(Buffer.concat(chunks));
    };
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => errors.push(chunk));
    child.on("error", error => finish(error));
    child.on("close", code => {
      if (code === 0) finish();
      else finish(new Error(`ffmpeg avatar filter failed (${code}): ${Buffer.concat(errors).toString("utf8").trim().slice(-300)}`));
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });
}

export const avatarCache = ttlCacheAsync<string, Uint8Array | null>(async (url) => {
  const parsed = URL.parse(url);
  if (!parsed || parsed.protocol !== "https:" || !AVATAR_HOSTS.has(parsed.hostname)) {
    logger.warn("[AVATAR] Недопустимый URL аватара", url);
    return null;
  }
  try {
    const response = await fetch(parsed, { signal: AbortSignal.timeout(5000), redirect: "error" });
    const cancel = () => { void response.body?.cancel().catch(() => null); };
    if (!response.ok) {
      cancel();
      logger.warn("[AVATAR] Не удалось загрузить аватар", url, response.status);
      return null;
    }
    const type = response.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) {
      cancel();
      logger.warn("[AVATAR] Аватар вернул не изображение", url, type);
      return null;
    }
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_UPLOAD_BYTES) {
      cancel();
      logger.warn("[AVATAR] Аватар больше лимита", url, length);
      return null;
    }
    const bytes = await response.bytes();
    if (bytes.length > MAX_UPLOAD_BYTES) {
      logger.warn("[AVATAR] Аватар больше лимита", url, bytes.length);
      return null;
    }
    if (!isAnimatedImage(bytes, type)) return bytes;
    try {
      return await firstFrameToPng(bytes);
    } catch (error) {
      logger.warn("[AVATAR] Не удалось извлечь первый кадр анимированного аватара", url, error);
      return null;
    }
  } catch (error) {
    logger.warn("[AVATAR] Не удалось загрузить аватар", url, error);
    return null;
  }
}, AVATAR_CACHE_TTL_MS, 50);
