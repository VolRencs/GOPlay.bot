import { authorizeUpload } from "#lib/guild-access.ts";
import { serveUploadFile, WELCOME_CONTENT_TYPES as contentTypes, welcomeUploadsDir } from "#lib/uploads.ts";

export async function GET(_: Request, context: RouteContext<"/uploads/welcome/[filename]">) {
  const { filename } = await context.params;
  const ext = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
  const type = contentTypes[ext];
  if (!type || !/^\d{15,22}-welcome\.[a-z0-9]+$/i.test(filename)) return new Response(null, { status: 404 });
  const guildId = filename.slice(0, filename.indexOf("-welcome."));
  const denied = await authorizeUpload(guildId);
  if (denied) return denied;
  return serveUploadFile(welcomeUploadsDir(), filename, type, "private, no-cache", { "x-content-type-options": "nosniff" });
}
