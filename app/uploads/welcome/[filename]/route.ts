import { authorizeUpload, jsonError } from "#lib/guild-access.ts";
import { logger } from "#lib/logger.ts";
import { serveUploadFile, WELCOME_CONTENT_TYPES as contentTypes, welcomeUploadsDir } from "#lib/uploads.ts";

export async function GET(request: Request, context: RouteContext<"/uploads/welcome/[filename]">) {
  try {
    const { filename } = await context.params;
    const match = /^(\d{15,22})-welcome(?:-[A-Za-z0-9_-]+)?\.([a-z0-9]+)$/i.exec(filename);
    if (!match) return new Response(null, { status: 404 });
    const [, guildId, extension] = match;
    const ext = extension!.toLowerCase();
    const type = contentTypes[ext];
    if (!type) return new Response(null, { status: 404 });
    const denied = await authorizeUpload(guildId!);
    if (denied) return denied;
    return serveUploadFile(welcomeUploadsDir(), filename, type, "private, no-cache", { "x-content-type-options": "nosniff" }, request);
  } catch (error) {
    logger.error("[UPLOADS] Ошибка выдачи фона приветствия", error);
    return jsonError("Внутренняя ошибка сервера.", 500, "internal");
  }
}
