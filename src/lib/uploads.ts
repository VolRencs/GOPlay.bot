import { randomUUID } from "node:crypto";
import { readFile, readdir, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { jsonError } from "./json.ts";

export const embedUploadsDir = (guildId: string) => join(process.cwd(), "data", "uploads", "embeds", guildId);
export const embedUploadPrefix = (guildId: string) => `/uploads/embeds/${guildId}/`;
export const eventUploadsDir = (guildId: string) => join(process.cwd(), "data", "uploads", "events", guildId);
export const eventUploadPrefix = (guildId: string) => `/uploads/events/${guildId}/`;
export const welcomeUploadsDir = () => join(process.cwd(), "data", "uploads", "welcome");
export const WELCOME_UPLOAD_PREFIX = "/uploads/welcome/";

export const UPLOAD_CONTENT_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
export const WELCOME_CONTENT_TYPES: Record<string, string> = Object.fromEntries(
  Object.entries(UPLOAD_CONTENT_TYPES).filter(([ext]) => ext === "png" || ext === "jpg" || ext === "webp"),
);
export const WELCOME_IMAGE_EXTENSIONS: Record<string, string> = Object.fromEntries(
  Object.entries(WELCOME_CONTENT_TYPES).map(([ext, mime]) => [mime, ext]),
);

export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data);
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => null);
    throw error;
  }
}

export function filenameFromUrl(prefix: string, url: string | null | undefined): string | null {
  if (!url?.startsWith(prefix)) return null;
  const filename = url.slice(prefix.length);
  if (!filename || filename.includes("/") || filename.includes("\\")) return null;
  if (filename === "." || filename === "..") return null;
  return filename;
}

export function extractFilenames(prefix: string, urls: (string | null | undefined)[]): string[] {
  return [...new Set(urls.flatMap(url => {
    const filename = filenameFromUrl(prefix, url);
    return filename ? [filename] : [];
  }))];
}

// Serve only a bare filename inside dir; reject path traversal.
export async function serveUploadFile(dir: string, filename: string, contentType: string, cacheControl: string, headers: Record<string, string> = {}): Promise<Response> {
  try {
    const path = join(dir, filename);
    if (!path.startsWith(dir + sep)) return new Response(null, { status: 404 });
    const bytes = await readFile(path);
    return new Response(bytes, { headers: { "content-type": contentType, "cache-control": cacheControl, ...headers } });
  } catch {
    return new Response(null, { status: 404 });
  }
}

export async function cleanupUnusedUploads<T>(dir: string, rows: Iterable<T>, filenamesOf: (row: T) => string[], minAgeMs: number): Promise<number> {
  const referenced = new Set<string>();
  for (const row of rows) for (const filename of filenamesOf(row)) referenced.add(filename);
  let failures = 0;
  try {
    const now = Date.now();
    const entries = await readdir(dir, { withFileTypes: true }).catch(error => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    });
    for (const entry of entries) {
      if ((entry.isFile() || entry.isSymbolicLink()) && !referenced.has(entry.name)) {
        if (minAgeMs > 0) {
          const info = await stat(join(dir, entry.name)).catch(() => null);
          if (!info || now - info.mtimeMs < minAgeMs) continue;
        }
        await unlink(join(dir, entry.name)).catch(() => { failures++; });
      }
    }
  } catch { failures++; }
  return failures;
}

export async function deleteWelcomeBackgrounds(guildId: string, keep?: string): Promise<string[]> {
  const dir = welcomeUploadsDir();
  const files = await readdir(dir).catch(() => [] as string[]);
  const results = await Promise.all(files.filter(name => (name.startsWith(`${guildId}-welcome.`) || name.startsWith(`${guildId}-welcome-`)) && name !== keep).map(async name => {
    try { await unlink(join(dir, name)); return null; }
    catch { return name; }
  }));
  return results.filter((name): name is string => name !== null);
}

export async function deleteGuildFiles(guildId: string): Promise<string[]> {
  if (!guildId) return ["Некорректный ID сервера"];
  const errors: string[] = [];
  try { await rm(embedUploadsDir(guildId), { recursive: true, force: true }); } catch { errors.push("embed-файлы"); }
  try { await rm(eventUploadsDir(guildId), { recursive: true, force: true }); } catch { errors.push("файлы событий"); }
  errors.push(...await deleteWelcomeBackgrounds(guildId));
  return errors;
}

// formData()/json() buffer the whole body before per-file limits, so reject early.
export function rejectOversized(request: Request, limitBytes = 32 * 1024 * 1024): Response | null {
  const raw = request.headers.get("content-length");
  if (raw === null) return jsonError("Не удалось определить размер запроса.", 411);
  const len = Number(raw);
  if (!Number.isFinite(len) || len < 0 || !Number.isInteger(len)) return jsonError("Некорректный размер запроса.");
  if (len > limitBytes) return jsonError("Запрос слишком большой.", 413);
  return null;
}
