import { randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readdir, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, sep } from "node:path";
import { Readable } from "node:stream";
import { MAX_FORM_BYTES, parseContentLength } from "./http.ts";
import { jsonError } from "./json.ts";
import { WELCOME_BACKGROUND_MIME_TYPES } from "./welcome.ts";

function findProjectRoot(start: string): string {
  let current = start;
  for (let depth = 0; depth < 12; depth++) {
    if (existsSync(join(current, "package.json")) && existsSync(join(current, "src", "db", "migrations"))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

export const projectRoot = findProjectRoot(import.meta.dirname);
export function projectPath(...parts: string[]): string {
  return join(projectRoot, ...parts);
}
export function resolveProjectPath(value: string): string {
  return isAbsolute(value) ? value : join(projectRoot, value);
}

export const embedUploadsDir = (guildId: string) => projectPath("data", "uploads", "embeds", guildId);
export const embedUploadPrefix = (guildId: string) => `/uploads/embeds/${guildId}/`;
export const eventUploadsDir = (guildId: string) => projectPath("data", "uploads", "events", guildId);
export const eventUploadPrefix = (guildId: string) => `/uploads/events/${guildId}/`;
export const welcomeUploadsDir = () => projectPath("data", "uploads", "welcome");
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

// Serve only a bare filename inside dir; reject path traversal.
export async function serveUploadFile(dir: string, filename: string, contentType: string, cacheControl: string, headers: Record<string, string> = {}, request?: Request): Promise<Response> {
  try {
    const path = join(dir, filename);
    if (!path.startsWith(dir + sep)) return new Response(null, { status: 404 });
    const info = await stat(path);
    if (!info.isFile()) return new Response(null, { status: 404 });
    const etag = `W/"${info.mtimeMs.toString(16)}-${info.size.toString(16)}"`;
    const responseHeaders = {
      "content-type": contentType,
      "content-length": String(info.size),
      "cache-control": cacheControl,
      etag,
      "last-modified": info.mtime.toUTCString(),
      ...headers,
    };
    const ifNoneMatch = request?.headers.get("if-none-match");
    if (ifNoneMatch) {
      const matches = ifNoneMatch.split(",").map(tag => tag.trim()).some(tag => {
        if (tag === "*") return true;
        const normalize = (value: string) => value.replace(/^W\//, "");
        return normalize(tag) === normalize(etag);
      });
      if (matches) return new Response(null, { status: 304, headers: responseHeaders });
    } else {
      const since = request?.headers.get("if-modified-since");
      if (since) {
        const timestamp = Date.parse(since);
        const mtimeSeconds = Math.floor(info.mtimeMs / 1000) * 1000;
        if (Number.isFinite(timestamp) && mtimeSeconds <= timestamp) return new Response(null, { status: 304, headers: responseHeaders });
      }
    }
    const stream = createReadStream(path);
    stream.on("error", () => null);
    return new Response(Readable.toWeb(stream) as ReadableStream, { headers: responseHeaders });
  } catch {
    return new Response(null, { status: 404 });
  }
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

// formData()/json() buffer the whole body before per-file limits, so reject early.
export function rejectOversized(request: Request, limitBytes = MAX_FORM_BYTES): Response | null {
  const declared = parseContentLength(request);
  if (declared.state === "missing") return jsonError("Не удалось определить размер запроса.", 411);
  if (declared.state === "invalid") return jsonError("Некорректный размер запроса.");
  if (declared.value > limitBytes) return jsonError("Запрос слишком большой.", 413);
  return null;
}
