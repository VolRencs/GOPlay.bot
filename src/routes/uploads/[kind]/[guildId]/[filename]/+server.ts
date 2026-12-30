import { embedUploadsDir, eventUploadsDir, UPLOAD_CONTENT_TYPES as contentTypes } from "#lib/uploads.ts";
import { serveUploadFile } from "#lib/upload-http.ts";
import { guildRoute } from "#lib/guild-access.ts";
const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const GET = guildRoute<{ kind: string; guildId: string; filename: string }>(async (request, { guildId, params }) => {
  const { kind, filename } = params;
  if ((kind !== "embeds" && kind !== "events") || !SAFE_FILENAME.test(filename)) return new Response(null, { status: 404 });
  const ext = filename.toLowerCase().split(".").pop()!;
  const type = contentTypes[ext];
  if (!type) return new Response(null, { status: 404 });
  const dir = kind === "embeds" ? embedUploadsDir(guildId) : eventUploadsDir(guildId);
  return serveUploadFile(dir, filename, type, "private, max-age=300, must-revalidate", { "x-content-type-options": "nosniff" }, request);
});
