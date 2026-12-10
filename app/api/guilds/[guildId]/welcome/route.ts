import { NextResponse } from "next/server.js";
import { mkdir, unlink } from "node:fs/promises";
import { createKeyedLock } from "#lib/cache.ts";
import { join } from "node:path";
import { guildRoute, jsonError } from "#lib/guild-access.ts";
import { welcomeQueries } from "#db/statements.ts";
import { fromDto, parseWelcomeInput, welcomeDefaults, type WelcomeDto } from "#contracts/welcome.ts";
import { MAX_IMAGE_DIMENSION, MAX_IMAGE_PIXELS } from "#lib/welcome.ts";
import { normalizeWelcomeImage } from "#lib/welcome-render.ts";
import { deleteWelcomeBackgrounds, rejectOversized, WELCOME_IMAGE_EXTENSIONS, WELCOME_UPLOAD_PREFIX, welcomeUploadsDir, writeFileAtomic } from "#lib/uploads.ts";
import { MAX_BACKGROUND_BYTES } from "#lib/constants.ts";
import { recordDashboardChange } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { logger } from "#lib/logger.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { welcomeState, welcomeView } from "#lib/settings-views.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";

const welcomeUploadLock = createKeyedLock();

export const GET = settingsGetRoute(guildId => welcomeState(guildId).state);

export const PUT = settingsPutRoute<WelcomeDto>({
  load: guildId => welcomeState(guildId),
  parse: body => parseWelcomeInput(body),
  validate: async (guildId, value) => {
    const result = await validateResources(guildId, {
      channels: { ids: [value.enabled ? value.channelId : null, value.goodbyeEnabled ? value.goodbyeChannelId : null], types: CHANNEL_TYPES.text },
    });
    return result.ok ? null : resourceError(result);
  },
  view: welcomeView,
  save: (guildId, state) => {
    const row = fromDto(state);
    welcomeQueries.upsert.run({
      guild_id: guildId,
      enabled: row.enabled,
      channel_id: row.channel_id,
      message: row.message,
      image_enabled: row.image_enabled,
      image_config_json: row.image_config_json,
      goodbye_enabled: row.goodbye_enabled,
      goodbye_channel_id: row.goodbye_channel_id,
      goodbye_message: row.goodbye_message,
    });
  },
  section: AUDIT_SECTION.welcome,
  prefix: "Приветствие: ",
  opaque: { "Настройки картинки": "изменены" },
  saveMissing: true,
});

export const DELETE = guildRoute(async (_request, { guildId, user }) => welcomeUploadLock(guildId, async () => {
  const hadBackground = Boolean(welcomeState(guildId).state.backgroundPath);
  welcomeQueries.clearBackground.run(guildId);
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
    const unavailable = (error as { code?: string }).code === "NATIVE_LOAD";
    return jsonError(unavailable ? "Обработка изображений недоступна на сервере." : "Не удалось обработать изображение. Загрузите другой файл.", unavailable ? 503 : 400);
  }
  const dir = welcomeUploadsDir(); await mkdir(dir, { recursive: true });
  const ext = normalized.format === "jpeg" ? "jpg" : "png";
  const filename = `${guildId}-welcome-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`, path = join(dir, filename), storedPath = `${WELCOME_UPLOAD_PREFIX}${filename}`;
  return welcomeUploadLock(guildId, async () => {
    try {
      await writeFileAtomic(path, normalized.data);
      const welcomeInput = { ...welcomeDefaults, imageEnabled: true };
      welcomeQueries.backgroundUpsert.run({ ...fromDto(welcomeInput), guild_id: guildId, background_path: storedPath });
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
