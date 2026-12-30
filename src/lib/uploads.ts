import { randomUUID } from "node:crypto";
import { readdir, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { projectPath } from "./paths.ts";
import { WELCOME_BACKGROUND_MIME_TYPES } from "./welcome.ts";


const uploadsRoot = () => process.env.UPLOADS_ROOT ?? projectPath("data", "uploads");
export const embedUploadsDir = (guildId: string) => join(uploadsRoot(), "embeds", guildId);
export const embedUploadPrefix = (guildId: string) => `/uploads/embeds/${guildId}/`;
export const eventUploadsDir = (guildId: string) => join(uploadsRoot(), "events", guildId);
export const eventUploadPrefix = (guildId: string) => `/uploads/events/${guildId}/`;
export const welcomeUploadsDir = () => join(uploadsRoot(), "welcome");
export const WELCOME_UPLOAD_PREFIX = "/uploads/welcome/";
export const WELCOME_FILENAME_PATTERN = /^(\d{15,22})-welcome-[A-Za-z0-9_-]+\.([a-z0-9]+)$/i;
export const WELCOME_PATH_PATTERN = /^\/uploads\/welcome\/\d{15,22}-welcome-[A-Za-z0-9_-]+\.(png|jpg|webp)$/;

export function welcomeBackgroundFilename(guildId: string, extension: string): string {
  return `${guildId}-welcome-${Date.now()}-${randomUUID().slice(0, 8)}.${extension}`;
}

export const UPLOAD_CONTENT_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

type ImageType = "png" | "jpeg" | "webp" | "gif";

export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "webp";
  if (bytes.length >= 6 && (String.fromCharCode(...bytes.subarray(0, 6)) === "GIF87a" || String.fromCharCode(...bytes.subarray(0, 6)) === "GIF89a")) return "gif";
  return null;
}

export const IMAGE_TYPE_BY_MIME: Record<string, ImageType> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
  "image/gif": "gif",
};
export const WELCOME_IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp",
} satisfies Record<(typeof WELCOME_BACKGROUND_MIME_TYPES)[number], string>;
export const WELCOME_CONTENT_TYPES: Record<string, string> = Object.fromEntries(
  Object.entries(WELCOME_IMAGE_EXTENSIONS).map(([mime, ext]) => [ext, mime]),
);

export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data, { flush: true });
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

export async function deleteUploadFiles(dir: string, filenames: readonly string[]): Promise<void> {
  await Promise.all([...new Set(filenames)].map(async filename => {
    if (!filename || filename === "." || filename === ".." || filename.includes("/") || filename.includes("\\")) return;
    await unlink(join(dir, filename)).catch(() => undefined);
  }));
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
  const results = await Promise.all(files.filter(name => name.startsWith(`${guildId}-welcome-`) && name !== keep).map(async name => {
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
