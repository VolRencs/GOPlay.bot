import { NextResponse } from "next/server.js";
import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { guildRoute } from "#lib/guild-access.ts";
import { jsonError } from "#lib/json.ts";
import { withTransaction } from "#db/database.ts";
import { welcomeQueries } from "#db/statements.ts";
import { bumpSettingsVersion } from "#lib/settings-version.ts";
import { fromDto, welcomeDefaults } from "#contracts/welcome.ts";
import { welcomeSection } from "#settings/index.ts";
import { MAX_IMAGE_DIMENSION, MAX_IMAGE_PIXELS } from "#lib/welcome.ts";
import { normalizeWelcomeImage } from "#lib/welcome-render.ts";
import { deleteWelcomeBackgrounds, rejectOversized, WELCOME_IMAGE_EXTENSIONS, WELCOME_UPLOAD_PREFIX, welcomeBackgroundFilename, welcomeUploadsDir, writeFileAtomic } from "#lib/uploads.ts";
import { MAX_BACKGROUND_BYTES } from "#lib/constants.ts";
import { recordDashboardChange } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { logger } from "#lib/logger.ts";
import { settingsGetRoute, settingsPutRoute, withSettingsLock } from "#lib/settings-route.ts";
import { welcomeState } from "#lib/settings-views.ts";

export const GET = settingsGetRoute(welcomeSection);
export const PUT = settingsPutRoute(welcomeSection);

export const DELETE = guildRoute(async (_request, { guildId, user }) => withSettingsLock(guildId, welcomeSection.key, async () => {
  const hadBackground = Boolean(welcomeState(guildId).state.backgroundPath);
  withTransaction(() => {
    welcomeQueries.clearBackground.run(guildId);
    bumpSettingsVersion(guildId);
  });
  const failedFiles = await deleteWelcomeBackgrounds(guildId);
  if (failedFiles.length) logger.warn("[WELCOME] Не удалось удалить файлы фона", guildId, failedFiles);
  if (hadBackground) recordDashboardChange(guildId, user, AUDIT_SECTION.welcome, "Удалён фон картинки приветствия.");
  return NextResponse.json({ ok: true, ...(failedFiles.length ? { warning: "Настройки очищены, но некоторые файлы фона удалить не удалось." } : {}) });
}));

export const POST = guildRoute(async (request, { guildId, user }) => {
  const oversized = rejectOversized(request, 6 * 1024 * 1024);
  if (oversized) return oversized;
  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Некорректный запрос.");
  const file = form.get("background");
  if (!(file instanceof File)) return jsonError("Выберите изображение");
  if (!WELCOME_IMAGE_EXTENSIONS[file.type] || file.size > MAX_BACKGROUND_BYTES) return jsonError("Допустимы PNG, JPG или WEBP до 5 МБ");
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
    const code = (error as { code?: string }).code;
    const message = error instanceof Error ? error.message : "";
    const unavailable = code === "NATIVE_LOAD" || code === "ERR_DLOPEN_FAILED" || code === "MODULE_NOT_FOUND"
      || /welcome-render|cannot open shared object|failed to load native/i.test(message);
    return jsonError(unavailable ? "Обработка изображений недоступна на сервере." : "Не удалось обработать изображение. Загрузите другой файл.", unavailable ? 503 : 400);
  }
  const dir = welcomeUploadsDir(); await mkdir(dir, { recursive: true });
  const ext = normalized.format === "jpeg" ? "jpg" : "png";
  const filename = welcomeBackgroundFilename(guildId, ext), path = join(dir, filename), storedPath = `${WELCOME_UPLOAD_PREFIX}${filename}`;
  return withSettingsLock(guildId, welcomeSection.key, async () => {
    try {
      await writeFileAtomic(path, normalized.data);
      const welcomeInput = { ...welcomeDefaults, imageEnabled: true };
      withTransaction(() => {
        welcomeQueries.backgroundUpsert.run({ ...fromDto(welcomeInput), guild_id: guildId, background_path: storedPath });
        bumpSettingsVersion(guildId);
      });
    } catch (error) {
      await unlink(path).catch(() => null);
      logger.error("[WELCOME] Не удалось сохранить фон", guildId, error);
      return jsonError("Не удалось сохранить фон. Попробуйте ещё раз.", 500);
    }
    const failedFiles = await deleteWelcomeBackgrounds(guildId, filename);
    if (failedFiles.length) logger.warn("[WELCOME] Не удалось удалить старые файлы фона", guildId, failedFiles);
    recordDashboardChange(guildId, user, AUDIT_SECTION.welcome, "Загружен новый фон картинки приветствия.");
    return NextResponse.json({ ok: true, backgroundPath: storedPath, ...(failedFiles.length ? { warning: "Фон загружен, но старые файлы удалить не удалось." } : {}) });
  });
});
