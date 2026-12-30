import { ttlCacheAsync } from "./cache.ts";
import { logger } from "./logger.ts";
import { MAX_UPLOAD_BYTES } from "./constants.ts";

const AVATAR_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const AVATAR_CACHE_TTL_MS = 60_000;

export const avatarCache = ttlCacheAsync<string, Buffer | null>(async (url) => {
  const parsed = URL.parse(url);
  if (!parsed || parsed.protocol !== "https:" || !AVATAR_HOSTS.has(parsed.hostname.toLowerCase())) {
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
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_UPLOAD_BYTES) {
      logger.warn("[AVATAR] Аватар больше лимита", url, bytes.length);
      return null;
    }
    return bytes;
  } catch (error) {
    logger.warn("[AVATAR] Не удалось загрузить аватар", url, error);
    return null;
  }
}, AVATAR_CACHE_TTL_MS, 50);
