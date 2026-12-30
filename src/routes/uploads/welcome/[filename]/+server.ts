import { authorizeUpload } from "#lib/guild-access.ts";
import { routeHandler } from "#lib/api-route.ts";
import { serveUploadFile } from "#lib/upload-http.ts";
import { WELCOME_CONTENT_TYPES as contentTypes, WELCOME_FILENAME_PATTERN, welcomeUploadsDir } from "#lib/uploads.ts";

export const GET = routeHandler({
  resolve: async event => {
    const filename = event.params.filename ?? "";
    const match = WELCOME_FILENAME_PATTERN.exec(filename);
    if (!match) return new Response(null, { status: 404 });
    const [, guildId, extension] = match;
    const type = contentTypes[extension!.toLowerCase()];
    if (!type) return new Response(null, { status: 404 });
    await authorizeUpload(guildId!, event.request.headers);
    return { filename, type };
  },
  handler: (request, { filename, type }) =>
    serveUploadFile(welcomeUploadsDir(), filename, type, "private, no-cache", { "x-content-type-options": "nosniff" }, request),
  errorLog: "[UPLOADS] Ошибка выдачи фона приветствия",
});
