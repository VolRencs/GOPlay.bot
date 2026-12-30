import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { cleanupUnusedUploads, deleteUploadFiles, embedUploadPrefix, embedUploadsDir, eventUploadPrefix, eventUploadsDir, extractFilenames, filenameFromUrl, IMAGE_TYPE_BY_MIME, sniffImageType, UPLOAD_CONTENT_TYPES, writeFileAtomic } from "./uploads.ts";
import { MAX_UPLOAD_BYTES } from "./constants.ts";
import { safeJson } from "./json.ts";
import { parseEventEmbed } from "./events/store.ts";
import type { EventEmbed } from "../contracts/events.ts";
import { embedsQueries, stmt } from "../db/statements.ts";
import { logger } from "./logger.ts";

const imageMimeTypes: readonly string[] = Object.keys(IMAGE_TYPE_BY_MIME);

const extensionOf = (filename: string): string => filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();

function extMime(filename: string): string {
  return UPLOAD_CONTENT_TYPES[extensionOf(filename)] ?? "image/jpeg";
}

export function setEmbedAsset(embed: { thumbnail?: { url?: string }; image?: { url?: string } }, target: "thumbnail" | "image", url: string): void {
  if (target === "thumbnail") embed.thumbnail = { url };
  else embed.image = { url };
}

export class AssetError extends Error {}

export type StoredAsset<T extends string> = { target: T; filename: string; file: File; bytes: Buffer };
type OriginalAsset<T extends string> = { target: T; url: string };

// Discord accepts files either as JSON or as multipart with payload_json.
export function discordMessageBody(bodyData: unknown, files: readonly { file: Blob; filename: string }[]): { body: BodyInit; headers: Record<string, string> } {
  if (!files.length) return { body: JSON.stringify(bodyData), headers: { "content-type": "application/json" } };
  const multipart = new FormData();
  multipart.set("payload_json", JSON.stringify(bodyData));
  files.forEach((asset, index) => multipart.append(`files[${index}]`, asset.file, asset.filename));
  return { body: multipart, headers: {} };
}

const safeName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "image";

function extMatchesMime(filename: string, mime: string): boolean {
  return UPLOAD_CONTENT_TYPES[extensionOf(filename)] === mime;
}

async function collectNewUploads<T extends string>(form: FormData | null, specs: readonly { formKey: string; target: T }[], setAsset: (target: T, url: string) => void): Promise<StoredAsset<T>[]> {
  const assets: StoredAsset<T>[] = [];
  for (const { formKey, target } of specs) {
    const file = form?.get(formKey);
    if (!(file instanceof File)) continue;
    if (!imageMimeTypes.includes(file.type) || file.size > MAX_UPLOAD_BYTES) throw new AssetError("Изображения: PNG, JPG, WEBP или GIF до 8 МБ");
    if (!extMatchesMime(file.name, file.type)) throw new AssetError("Расширение файла не соответствует его типу");
    const bytes = Buffer.from(await file.arrayBuffer());
    if (sniffImageType(bytes) !== IMAGE_TYPE_BY_MIME[file.type]) throw new AssetError("Содержимое файла не соответствует заявленному типу изображения");
    const filename = `${target}-${Date.now()}-${randomUUID().slice(0, 8)}-${safeName(file.name)}`;
    setAsset(target, `attachment://${filename}`);
    assets.push({ target, filename, file, bytes });
  }
  return assets;
}

export async function reattachStoredAssets<T extends string>(opts: {
  targets: readonly T[];
  urlOf: (target: T) => string | undefined;
  skipTargets: readonly T[];
  prefix: string;
  dir: string;
  setAsset: (target: T, url: string) => void;
  optional?: boolean;
}): Promise<{ assets: StoredAsset<T>[]; originals: OriginalAsset<T>[] }> {
  const assets: StoredAsset<T>[] = [];
  const originals: OriginalAsset<T>[] = [];
  for (const target of opts.targets) {
    if (opts.skipTargets.includes(target)) continue;
    const currentUrl = opts.urlOf(target);
    if (!currentUrl?.startsWith(opts.prefix)) continue;
    const filename = filenameFromUrl(opts.prefix, currentUrl);
    if (!filename) { if (opts.optional) continue; throw new AssetError("Не удалось найти сохранённое изображение."); }
    let bytes: Buffer;
    try {
      bytes = await readFile(join(opts.dir, filename));
    } catch {
      if (opts.optional) continue;
      throw new AssetError("Не удалось прочитать сохранённое изображение.");
    }
    originals.push({ target, url: currentUrl });
    opts.setAsset(target, `attachment://${filename}`);
    assets.push({ target, filename, file: new File([new Uint8Array(bytes)], filename, { type: extMime(filename) }), bytes });
  }
  return { assets, originals };
}

export type UploadAssetSet<T extends string> = {
  assets: StoredAsset<T>[];
  originals: { target: T; url: string }[];
};

export async function collectFormAssets<T extends string>(input: {
  form: FormData | null;
  specs: readonly { formKey: string; target: T }[];
  targets: readonly T[];
  urlOf: (target: T) => string | undefined;
  prefix: string;
  dir: string;
  setAsset: (target: T, url: string) => void;
}): Promise<UploadAssetSet<T>> {
  const assets = await collectNewUploads(input.form, input.specs, input.setAsset);
  const stored = await reattachStoredAssets<T>({
    targets: input.targets,
    urlOf: input.urlOf,
    skipTargets: assets.map(asset => asset.target),
    prefix: input.prefix,
    dir: input.dir,
    setAsset: input.setAsset,
  });
  return { assets: [...assets, ...stored.assets], originals: stored.originals };
}

export async function persistUploadedAssets<T extends string>(dir: string, prefix: string, assets: readonly StoredAsset<T>[], originals: readonly OriginalAsset<T>[], setAsset: (target: T, url: string) => void): Promise<void> {
  if (!assets.length) return;
  await mkdir(dir, { recursive: true });
  for (const asset of assets) {
    const saved = originals.find(entry => entry.target === asset.target);
    if (saved) { setAsset(asset.target, saved.url); continue; }
    await writeFileAtomic(join(dir, asset.filename), asset.bytes);
    setAsset(asset.target, prefix + asset.filename);
  }
}

function uploadedFilenames<T extends string>(assets: readonly StoredAsset<T>[], originals: readonly OriginalAsset<T>[]): string[] {
  const kept = new Set(originals.map(entry => entry.target));
  return assets.filter(asset => !kept.has(asset.target)).map(asset => asset.filename);
}

export async function removeUploadedAssets<T extends string>(dir: string, assets: readonly StoredAsset<T>[], originals: readonly OriginalAsset<T>[]): Promise<void> {
  await deleteUploadFiles(dir, uploadedFilenames(assets, originals));
}

export function eventImageNames(embedJson: string, guildId: string): string[] {
  const embed = parseEventEmbed(embedJson);
  return extractFilenames(eventUploadPrefix(guildId), [embed.thumbnail?.url, embed.image?.url]);
}

async function deleteUnreferencedUploads(dir: string, filenames: readonly string[], referenced: Iterable<string>): Promise<void> {
  if (!filenames.length) return;
  const keep = new Set(referenced);
  await deleteUploadFiles(dir, filenames.filter(filename => !keep.has(filename)));
}

export async function deleteUnusedEventImages(guildId: string, filenames: readonly string[]): Promise<void> {
  if (!filenames.length) return;
  await deleteUnreferencedUploads(eventUploadsDir(guildId), filenames, stmt.eventEmbeds.all(guildId).flatMap(row => eventImageNames(row.embed_json, guildId)));
}

export async function reattachEventImages(guildId: string, embed: EventEmbed): Promise<UploadAssetSet<"thumbnail" | "image">> {
  return reattachStoredAssets<"thumbnail" | "image">({
    targets: ["thumbnail", "image"],
    urlOf: target => target === "thumbnail" ? embed.thumbnail?.url : embed.image?.url,
    skipTargets: [],
    prefix: eventUploadPrefix(guildId),
    dir: eventUploadsDir(guildId),
    setAsset: (target, url) => setEmbedAsset(embed, target, url),
    optional: true,
  });
}

export async function cleanupUnusedEventImages(guildId: string): Promise<void> {
  await cleanupUnusedUploads(eventUploadsDir(guildId), stmt.eventEmbeds.all(guildId), row => eventImageNames(row.embed_json, guildId), 60 * 60_000);
}

export function embedImageNames(payloadJson: string, guildId: string): string[] {
  const payload = safeJson<{ author?: { iconUrl?: string }; thumbnail?: { url?: string }; image?: { url?: string } }>(payloadJson, {});
  return extractFilenames(embedUploadPrefix(guildId), [payload.author?.iconUrl, payload.thumbnail?.url, payload.image?.url]);
}

export async function cleanupUnusedEmbedImages(guildId: string): Promise<void> {
  await cleanupUnusedUploads(embedUploadsDir(guildId), embedsQueries.payloads.all(guildId), row => embedImageNames(row.payload_json, guildId), 60 * 60_000);
}

export async function deleteUnusedEmbedImages(guildId: string, filenames: readonly string[]): Promise<void> {
  if (!filenames.length) return;
  await deleteUnreferencedUploads(embedUploadsDir(guildId), filenames, embedsQueries.payloads.all(guildId).flatMap(row => embedImageNames(row.payload_json, guildId)));
}

export async function sweepUnusedUploads(): Promise<void> {
  for (const { id: guildId } of stmt.guildIds.all()) {
    await cleanupUnusedEmbedImages(guildId).catch(error => logger.warn("[UPLOADS] Ошибка очистки embed-файлов", guildId, error));
    await cleanupUnusedEventImages(guildId).catch(error => logger.warn("[UPLOADS] Ошибка очистки файлов событий", guildId, error));
  }
}
