import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { welcomeQueries } from "../db/statements.ts";
import { fromDto, welcomeDefaults } from "../contracts/welcome.ts";
import { welcomeSection, welcomeState } from "../settings/index.ts";
import { MAX_BACKGROUND_BYTES } from "./constants.ts";
import { commitGuildChange, recordDashboardChange } from "./dashboard-audit.ts";
import { ApiError } from "./json.ts";
import { AUDIT_SECTION } from "./labels.ts";
import { logger } from "./logger.ts";
import { withSettingsLock } from "./settings-route.ts";
import { deleteWelcomeBackgrounds, WELCOME_IMAGE_EXTENSIONS, WELCOME_UPLOAD_PREFIX, welcomeBackgroundFilename, welcomeUploadsDir, writeFileAtomic } from "./uploads.ts";
import { MAX_IMAGE_DIMENSION, MAX_IMAGE_PIXELS } from "./welcome.ts";
import { isWelcomeRenderUnavailable, normalizeWelcomeImage } from "./welcome-render.ts";

type Actor = { id: string; name: string };

export function clearWelcomeBackground(guildId: string, user: Actor): Promise<{ ok: true; warning?: string }> {
  return withSettingsLock(guildId, welcomeSection.key, async () => {
    const hadBackground = Boolean(welcomeState(guildId).state.backgroundPath);
    if (hadBackground) {
      commitGuildChange(guildId, () => welcomeQueries.clearBackground.run(guildId), () => {
        recordDashboardChange(guildId, user, AUDIT_SECTION.welcome, "Удалён фон картинки приветствия.", true);
      });
    }
    const failedFiles = await deleteWelcomeBackgrounds(guildId);
    if (failedFiles.length) logger.warn("[WELCOME] Не удалось удалить файлы фона", guildId, failedFiles);
    return { ok: true, ...(failedFiles.length ? { warning: "Настройки очищены, но некоторые файлы фона удалить не удалось." } : {}) };
  });
}

export async function uploadWelcomeBackground(guildId: string, user: Actor, file: File): Promise<{ ok: true; backgroundPath: string; warning?: string }> {
  if (!WELCOME_IMAGE_EXTENSIONS[file.type] || file.size > MAX_BACKGROUND_BYTES) {
    throw new ApiError(400, "Допустимы PNG, JPG или WEBP до 5 МБ");
  }
  let normalized;
  try {
    normalized = await normalizeWelcomeImage(Buffer.from(await file.arrayBuffer()), {
      maxDimension: MAX_IMAGE_DIMENSION,
      maxPixels: MAX_IMAGE_PIXELS,
      format: "jpeg",
      quality: 88,
    });
  } catch (error) {
    logger.warn("[WELCOME] Не удалось обработать фон", guildId, error);
    const unavailable = isWelcomeRenderUnavailable(error);
    throw new ApiError(unavailable ? 503 : 400, unavailable ? "Обработка изображений недоступна на сервере." : "Не удалось обработать изображение. Загрузите другой файл.");
  }
  const dir = welcomeUploadsDir();
  await mkdir(dir, { recursive: true });
  const ext = normalized.format === "jpeg" ? "jpg" : "png";
  const filename = welcomeBackgroundFilename(guildId, ext);
  const path = join(dir, filename);
  const storedPath = `${WELCOME_UPLOAD_PREFIX}${filename}`;
  return withSettingsLock(guildId, welcomeSection.key, async () => {
    try {
      await writeFileAtomic(path, normalized.data);
      const welcomeInput = { ...welcomeDefaults, imageEnabled: true };
      commitGuildChange(guildId, () => {
        welcomeQueries.backgroundUpsert.run({ ...fromDto(welcomeInput), guild_id: guildId, background_path: storedPath });
      }, () => recordDashboardChange(guildId, user, AUDIT_SECTION.welcome, "Загружен новый фон картинки приветствия.", true));
    } catch (error) {
      await unlink(path).catch(() => null);
      logger.error("[WELCOME] Не удалось сохранить фон", guildId, error);
      throw new ApiError(500, "Не удалось сохранить фон. Попробуйте ещё раз.");
    }
    const failedFiles = await deleteWelcomeBackgrounds(guildId, filename);
    if (failedFiles.length) logger.warn("[WELCOME] Не удалось удалить старые файлы фона", guildId, failedFiles);
    return { ok: true, backgroundPath: storedPath, ...(failedFiles.length ? { warning: "Фон загружен, но старые файлы удалить не удалось." } : {}) };
  });
}
