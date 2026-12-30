import { spawn } from "node:child_process";
import { once } from "node:events";
import { logger } from "../logger.ts";
import { count, time } from "../perf.ts";
import { createLimiter, memoProbe } from "../cache.ts";
import { MAX_DURATION_SECONDS, MAX_PLAYLIST, type Track } from "./types.ts";
import type { AudioResult, ResolveOptions, ResolveResult, VideoResult } from "ytrust";

type YtrustModule = typeof import("ytrust");

export type BackendFailure = { ok: false; code: string; message: string };
type BackendResult<T> = { ok: true; value: T } | BackendFailure;

const DEFAULT_TIMEOUT_SEC = 15;

let backendPromise: Promise<YtrustModule> | null = null;
let reportedVersion = false;
let probeWarned = false;

/** Load the native addon lazily so a music failure cannot take down the bot. */
function loadBackend(): Promise<YtrustModule> {
  backendPromise ??= import("ytrust").catch(error => {
    backendPromise = null;
    throw error;
  });
  return backendPromise;
}

function normalizeFailure(error: unknown): BackendFailure {
  const message = error instanceof Error ? error.message : String(error);
  const rawCode = typeof error === "object" && error !== null && "code" in error
    ? (error as { code?: unknown }).code
    : undefined;
  const code = typeof rawCode === "string" && rawCode ? rawCode : "UNKNOWN";
  return { ok: false, code, message };
}

function envTimeout(): number {
  const value = Number(process.env.YTRUST_TIMEOUT);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_TIMEOUT_SEC;
  return Math.max(1, Math.trunc(value));
}

function baseOptions(): ResolveOptions {
  const options: ResolveOptions = { timeout: envTimeout() };
  const cookies = process.env.YTRUST_COOKIES?.trim();
  if (cookies) options.cookiesPath = cookies;
  const browser = process.env.YTRUST_COOKIES_FROM_BROWSER?.trim();
  if (browser) options.cookiesFromBrowser = browser;
  const proxy = process.env.YTRUST_PROXY?.trim();
  if (proxy) options.proxy = proxy;
  return options;
}

export function backendOptions(playlistLimit?: number): ResolveOptions {
  const options = baseOptions();
  if (playlistLimit !== undefined) {
    const limit = Math.max(1, Math.trunc(playlistLimit));
    options.playlistLimit = limit;
    options.playlistItems = `1-${limit}`;
  }
  return options;
}

export const probeMusicBackend = memoProbe(async () => {
  try {
    const module = await loadBackend();
    const version = module.version();
    if (!reportedVersion) {
      reportedVersion = true;
      logger.info("[MUSIC] ytrust", version);
    }
    probeWarned = false;
    return true;
  } catch {
    if (!probeWarned) {
      probeWarned = true;
      logger.warn("[MUSIC] ytrust недоступен");
    }
    return false;
  }
});

async function callBackend<T>(run: (module: YtrustModule) => Promise<T>): Promise<BackendResult<T>> {
  try {
    const module = await loadBackend();
    return { ok: true, value: await run(module) };
  } catch (error) {
    return normalizeFailure(error);
  }
}

export function resolveMedia(input: string, options: ResolveOptions): Promise<BackendResult<ResolveResult>> {
  return callBackend(module => module.resolve(input, options));
}

export function resolveAudioMedia(input: string): Promise<BackendResult<AudioResult>> {
  // ytrust.resolveAudio enforces noPlaylist and waits out YouTube's cold CDN edge
  // before returning the URL, so ffmpeg starts against a playable stream.
  return callBackend(module => module.resolveAudio(input, { ...baseOptions(), ensurePlayable: true }));
}


export const FFMPEG = process.env.FFMPEG_PATH?.trim() || "ffmpeg";

const ALLOWED_MEDIA_HOSTS = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be",
  "youtube-nocookie.com", "www.youtube-nocookie.com",
]);

export function isAllowedMediaUrl(query: string): boolean {
  const url = URL.parse(query);
  return Boolean(url && (url.protocol === "https:" || url.protocol === "http:") && ALLOWED_MEDIA_HOSTS.has(url.hostname.toLowerCase()));
}

export function isAllowedStreamUrl(value: string): boolean {
  const url = URL.parse(value);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return false;
  const host = url.hostname.toLowerCase();
  if (host === "googlevideo.com" || host.endsWith(".googlevideo.com")) return true;
  return ALLOWED_MEDIA_HOSTS.has(host);
}

// SSRF guard: only allowlisted YouTube hosts reach the resolver.
export const safeMediaTarget = (query: string): string | null => (isAllowedMediaUrl(query) ? query : null);

/** Keep signed URLs and credentials out of logs and error details. */
export function redactMediaUrl(value: string): string {
  return value.replace(/https?:\/\/[^\s"'<>]+/g, raw => {
    const url = URL.parse(raw);
    if (!url) return raw;
    const host = url.hostname.toLowerCase();
    const sensitiveQuery = [...url.searchParams.keys()].some(key => /^(?:sig|signature|token|expires?|key|api_key|auth|password|secret|ip)$/i.test(key));
    if (host === "googlevideo.com" || host.endsWith(".googlevideo.com") || url.username || url.password || sensitiveQuery) {
      return `${url.protocol}//${host}/[redacted]`;
    }
    return raw;
  });
}

export function isSingleYouTubeVideoUrl(query: string): boolean {
  if (!/^https?:\/\//i.test(query)) return false;
  const url = URL.parse(query);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  if (!ALLOWED_MEDIA_HOSTS.has(host)) return false;
  if (url.searchParams.has("list")) return false;
  if (host === "youtu.be" || host === "www.youtu.be") return url.pathname.slice(1) !== "";
  const m = url.pathname.match(/^\/(watch|shorts|live|embed|v)(?:\/([^/]+))?$/i);
  if (!m) return false;
  return (m[2] ?? url.searchParams.get("v") ?? "") !== "";
}

async function probeBinary(command: string, args: string[], capture: boolean, verdict: (code: number | null, stdout: string) => boolean): Promise<boolean> {
  try {
    const proc = spawn(command, args, { stdio: capture ? ["ignore", "pipe", "ignore"] : "ignore", windowsHide: true, signal: AbortSignal.timeout(5_000) });
    let stdout = "";
    if (capture) proc.stdout!.on("data", (chunk: Buffer) => { stdout += String(chunk); });
    return verdict((await once(proc, "close"))[0] as number | null, stdout);
  } catch {
    return false;
  }
}

export const probeFfmpeg = memoProbe(() => probeBinary(FFMPEG, ["-version"], false, code => code === 0));
export const probeOpus = memoProbe(() => probeBinary(FFMPEG, ["-hide_banner", "-encoders"], true, (code, out) => code === 0 && /libopus/i.test(out)));

type RawFormat = Record<string, unknown>;
type MetaLike = {
  duration?: unknown;
  thumbnail?: unknown;
  thumbnails?: unknown;
  best_audio?: unknown;
};
type HeaderSource = { http_headers?: unknown };
type ExpirySource = { expires_at?: unknown };
type CachedMeta = {
  title: string;
  duration: number;
  thumbnail?: string;
  mediaUrl?: string;
  mediaHeaders?: Record<string, string>;
  mediaUrlExpiresAt?: number;
};
const singleMeta = new Map<string, CachedMeta>();
const listMeta = new Map<string, { at: number; tracks: Track[] }>();
const LIST_META_TTL = 6 * 3_600_000;
const MEDIA_URL_TTL_MS = 30 * 60_000;
export const MEDIA_RESOLVE_TIMEOUT_MS = 60_000;
const RESOLVE_TIMEOUT_MS = 45_000;
const META_CACHE_CAP = 500;

function evictOldest<K, V>(map: Map<K, V>): void {
  if (map.size >= META_CACHE_CAP) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export function normalizeTrackKey(query: string): string {
  const trimmed = query.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed.toLowerCase();
  const url = URL.parse(trimmed);
  if (!url) return trimmed.toLowerCase();
  url.hostname = url.hostname.replace(/^(?:www|m|music)\./i, "").toLowerCase();
  for (const junk of ["t", "si", "feature", "pp"]) url.searchParams.delete(junk);
  const list = url.searchParams.get("list");
  const suffix = list ? `&list=${encodeURIComponent(list)}` : "";
  const path = url.pathname.replace(/\/+$/, "");
  const short = path.match(/^\/(shorts|embed|live|v)\/([\w-]{5,})$/i);
  if (url.hostname === "youtu.be") return `https://youtube.com/watch?v=${path.slice(1)}${suffix}`;
  if (short) return `https://youtube.com/watch?v=${short[2]}${suffix}`;
  if (path === "/watch") {
    const video = url.searchParams.get("v");
    if (video) return `https://youtube.com/watch?v=${encodeURIComponent(video)}${suffix}`;
  }
  return `https://${url.hostname}${path}${url.search}`;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isUsableFormat(value: unknown): value is RawFormat {
  if (!value || typeof value !== "object") return false;
  const format = value as RawFormat;
  return format.playable !== false
    && typeof format.url === "string" && /^https:\/\//i.test(format.url)
    && typeof format.protocol === "string" && /^(?:https?(?:\+cipher)?|m3u8_native)$/.test(format.protocol);
}

export function pickAudioFormat(meta: MetaLike): RawFormat | null {
  return isUsableFormat(meta.best_audio) ? meta.best_audio : null;
}

export function formatHeaders(format: HeaderSource): Record<string, string> | undefined {
  const raw = format.http_headers;
  if (!raw || typeof raw !== "object") return undefined;
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string" && value) headers[key] = value;
  }
  return Object.keys(headers).length ? headers : undefined;
}

export function formatExpiresAt(format: ExpirySource): number | undefined {
  const value = finiteNumber(format.expires_at);
  return value && value > 0 ? value * 1000 : undefined;
}

function pickThumbnail(meta: MetaLike): string | undefined {
  if (typeof meta.thumbnail === "string" && meta.thumbnail) return meta.thumbnail;
  const thumbnails = Array.isArray(meta.thumbnails) ? meta.thumbnails : [];
  const usable = thumbnails.filter((item): item is { url: string } => Boolean(item && typeof item === "object" && typeof (item as { url?: unknown }).url === "string"));
  return usable.at(-1)?.url;
}

type MetaFields = {
  duration: number;
  thumbnail?: string;
  mediaUrl?: string;
  mediaHeaders?: Record<string, string>;
  mediaUrlExpiresAt?: number;
};

type OptionalMetaFields = {
  thumbnail?: string | undefined;
  mediaUrl?: string | undefined;
  mediaHeaders?: Record<string, string> | undefined;
  mediaUrlExpiresAt?: number | undefined;
};

function buildMetaFields(duration: number, fields: OptionalMetaFields): MetaFields {
  return {
    duration,
    ...(fields.thumbnail ? { thumbnail: fields.thumbnail } : {}),
    ...(fields.mediaUrl ? { mediaUrl: fields.mediaUrl } : {}),
    ...(fields.mediaHeaders ? { mediaHeaders: fields.mediaHeaders } : {}),
    ...(fields.mediaUrlExpiresAt ? { mediaUrlExpiresAt: fields.mediaUrlExpiresAt } : {}),
  };
}

function metaFields(meta: MetaLike): MetaFields {
  const format = pickAudioFormat(meta);
  const mediaUrl = format && typeof format.url === "string" && format.url ? format.url : undefined;
  return buildMetaFields(finiteNumber(meta.duration) ?? 0, {
    thumbnail: pickThumbnail(meta),
    mediaUrl,
    mediaHeaders: format ? formatHeaders(format) : undefined,
    mediaUrlExpiresAt: format ? formatExpiresAt(format) ?? Date.now() + MEDIA_URL_TTL_MS : undefined,
  });
}

function cacheSingleMeta(key: string, meta: CachedMeta): void {
  evictOldest(singleMeta);
  singleMeta.delete(key);
  singleMeta.set(key, meta);
}

function trackFromFullMeta(meta: VideoResult, fallbackQuery: string, requestedBy: string): Track | null {
  const fields = metaFields(meta);
  if (fields.duration > MAX_DURATION_SECONDS) return null;
  const track: Track = {
    query: String(meta.webpage_url ?? fallbackQuery),
    title: String(meta.title ?? fallbackQuery),
    requestedBy,
    ...fields,
  };
  cacheSingleMeta(normalizeTrackKey(track.query), { title: track.title, ...fields });
  return track;
}

const RESOLVE_CONCURRENCY = 3;
const withResolveSlot = createLimiter(RESOLVE_CONCURRENCY);

const TIMED_OUT = Symbol("timed-out");
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(TIMED_OUT), ms);
    timer.unref();
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); },
    );
  });
}

let orphanedResolves = 0;
const MAX_ORPHANED_RESOLVES = 2;

type ResolveRun = { meta: ResolveResult | null; error: BackendFailure | null };
const RESOLVE_TIMEOUT: ResolveRun = { meta: null, error: { ok: false, code: "TIMEOUT", message: "resolve timed out" } };
const MEDIA_TIMEOUT: BackendFailure = { ok: false, code: "TIMEOUT", message: "media resolve timed out" };

export async function runInResolveSlot<T>(start: () => Promise<T>, timeoutMs: number, timeoutResult: T): Promise<T> {
  if (orphanedResolves >= MAX_ORPHANED_RESOLVES) return timeoutResult;
  const release = await withResolveSlot.acquire();
  let work: Promise<T>;
  try {
    work = start();
  } catch (error) {
    release();
    throw error;
  }
  let value: T | typeof TIMED_OUT;
  try {
    value = await withTimeout(work, timeoutMs);
  } catch (error) {
    release();
    throw error;
  }
  if (value !== TIMED_OUT) {
    release();
    return value;
  }
  // The caller must not wait for a stuck native resolve. Keep the slot occupied
  // in the background for a bounded number of orphaned workers so new calls can
  // still time out and release their callers.
  if (orphanedResolves < MAX_ORPHANED_RESOLVES) {
    orphanedResolves++;
    void work.then(() => undefined, () => undefined).finally(() => {
      orphanedResolves--;
      release();
    });
  } else {
    release();
    void work.catch(() => undefined);
  }
  return timeoutResult;
}

function runResolve(query: string, playlistLimit: number): Promise<ResolveRun> {
  return runInResolveSlot(() => runResolveOnce(query, playlistLimit), RESOLVE_TIMEOUT_MS, RESOLVE_TIMEOUT);
}

async function runResolveOnce(query: string, playlistLimit: number): Promise<ResolveRun> {
  const target = safeMediaTarget(query);
  if (!target) {
    return { meta: null, error: { ok: false, code: "UNSUPPORTED_URL", message: "unsupported-url" } };
  }
  const result = await resolveMedia(target, backendOptions(playlistLimit));
  return result.ok ? { meta: result.value, error: null } : { meta: null, error: result };
}

export type ResolveErrorKind =
  | "botcheck"
  | "age-restricted"
  | "private"
  | "unavailable"
  | "unsupported-url"
  | "invalid-query"
  | "no-audio"
  | "cookies"
  | "network"
  | "challenge-failed"
  | "backend-unavailable"
  | "too-long"
  | "unknown";

export function mapBackendError(code: string): ResolveErrorKind {
  switch (code) {
    case "BOTCHECK": return "botcheck";
    case "AGE_RESTRICTED": return "age-restricted";
    case "PRIVATE": return "private";
    case "UNAVAILABLE": return "unavailable";
    case "UNSUPPORTED_URL": return "unsupported-url";
    case "INVALID_INPUT": return "invalid-query";
    case "NO_AUDIO": case "FORMAT_NOT_FOUND": return "no-audio";
    case "COOKIES": return "cookies";
    case "TIMEOUT": case "NETWORK": case "HTTP": case "INVALID_RESPONSE": return "network";
    case "CHALLENGE_FAILED": return "challenge-failed";
    case "NATIVE_LOAD": return "backend-unavailable";
    default: return "unknown";
  }
}

const DROP_ON_HYDRATION = new Set([
  "PRIVATE", "UNAVAILABLE", "UNSUPPORTED_URL", "INVALID_INPUT",
  "NO_AUDIO", "FORMAT_NOT_FOUND", "CHALLENGE_FAILED", "TOO_LONG", "UNSAFE_URL",
]);

/** Configuration problems (cookies, native addon) must not silently drain the queue. */
export function shouldDropTrackOnHydration(code: string | undefined): boolean {
  return Boolean(code && DROP_ON_HYDRATION.has(code));
}

type ResolveTracksResult = { tracks: Track[]; error: ResolveErrorKind | null; playlist: boolean };

export async function resolveTracks(query: string, requestedBy: string, playlistLimit = MAX_PLAYLIST): Promise<ResolveTracksResult> {
  const limit = Math.max(1, Math.min(MAX_PLAYLIST, Math.trunc(playlistLimit)));
  const limited = limit < MAX_PLAYLIST;
  const cacheKey = normalizeTrackKey(query);
  const cached = listMeta.get(cacheKey);
  if (cached && Date.now() - cached.at < LIST_META_TTL) {
    const picked = limited ? cached.tracks.slice(0, limit) : cached.tracks;
    return { tracks: picked.map(track => ({ ...track, requestedBy })), error: null, playlist: true };
  }
  const { meta, error } = await runResolve(query, limit);
  if (!meta) return { tracks: [], error: mapBackendError(error?.code ?? "UNKNOWN"), playlist: false };
  if (meta._type !== "playlist") {
    const track = trackFromFullMeta(meta, query, requestedBy);
    return track ? { tracks: [track], error: null, playlist: false } : { tracks: [], error: "too-long", playlist: false };
  }
  const entries = meta.entries;
  if (!entries.length) return { tracks: [], error: "unavailable", playlist: true };
  const tracks: Track[] = [];
  let skippedLong = false;
  for (const entry of entries.slice(0, limit)) {
    const raw = entry.url || entry.id;
    if (!raw) continue;
    const duration = typeof entry.duration === "number" && entry.duration > 0 ? entry.duration : undefined;
    if (duration && duration > MAX_DURATION_SECONDS) { skippedLong = true; continue; }
    const thumbnail = entry.thumbnail ?? pickThumbnail(entry);
    const query = entry.id
      ? `https://www.youtube.com/watch?v=${entry.id}`
      : raw.startsWith("http") ? raw : `https://www.youtube.com/watch?v=${raw}`;
    tracks.push({
      query,
      title: String(entry.title ?? raw),
      requestedBy,
      ...(duration ? { duration } : {}),
      ...(thumbnail ? { thumbnail } : {}),
    });
  }
  if (!tracks.length && skippedLong) return { tracks: [], error: "too-long", playlist: true };
  // The cache owns the stored objects; callers mutate returned tracks while hydrating.
  if (!limited && tracks.length) {
    evictOldest(listMeta);
    listMeta.delete(cacheKey);
    listMeta.set(cacheKey, { at: Date.now(), tracks });
  }
  return { tracks: tracks.map(track => ({ ...track })), error: null, playlist: true };
}

type HydrateHooks = {
  onTooLong: (guildId: string, track: Track) => void;
  onFailure: (guildId: string, track: Track, code: string) => void;
  onChange: (guildId: string) => void;
};
let hydrateHooks: HydrateHooks | null = null;
export function setHydrateHooks(hooks: HydrateHooks): void { hydrateHooks = hooks; }

export function hydrateTrackMeta(track: Track, guildId: string): void {
  if (track.hydrating) return;
  if (track.duration && track.duration > MAX_DURATION_SECONDS) {
    logger.info("[MUSIC] Трек длиннее лимита — пропускаю", guildId, track.title);
    hydrateHooks?.onTooLong(guildId, track);
    return;
  }
  track.hydrating = true;
  void ensureFreshMediaUrl(track).then(result => {
    track.hydrating = false;
    if (!result.ok) {
      if (result.code === "TOO_LONG") {
        logger.info("[MUSIC] Трек длиннее лимита — пропускаю", guildId, track.title);
        hydrateHooks?.onTooLong(guildId, track);
        return;
      }
      if (shouldDropTrackOnHydration(result.code)) {
        logger.warn("[MUSIC] Трек недоступен — убираю из очереди", guildId, track.title, result.code, redactMediaUrl(result.detail).slice(0, 200));
        hydrateHooks?.onFailure(guildId, track, result.code ?? "UNKNOWN");
      }
      return;
    }
    hydrateHooks?.onChange(guildId);
  }).catch((error: unknown) => {
    track.hydrating = false;
    logger.warn("[MUSIC] Не удалось подготовить трек", guildId, redactMediaUrl(String(error)).slice(0, 200));
  });
}

type MediaSource = { url: string; headers?: Record<string, string> };
type MediaSourceResult = { ok: true; source: MediaSource } | { ok: false; detail: string; code?: string };

const mediaRefreshes = new Map<string, Promise<MediaSourceResult>>();

function freshSource(url: string | undefined, headers: Record<string, string> | undefined, expiresAt: number | undefined): MediaSource | null {
  if (!url || !expiresAt || expiresAt - 60_000 <= Date.now() || !isAllowedStreamUrl(url)) return null;
  return { url, ...(headers ? { headers } : {}) };
}

function setMedia(track: Track, url: string, headers: Record<string, string> | undefined, expiresAt: number): void {
  track.mediaUrl = url;
  if (headers) track.mediaHeaders = headers;
  else delete track.mediaHeaders;
  track.mediaUrlExpiresAt = expiresAt;
}

function applyCachedMeta(track: Track, meta: CachedMeta): void {
  track.title = meta.title;
  if (meta.duration > 0) track.duration = meta.duration;
  if (meta.thumbnail) track.thumbnail = meta.thumbnail;
}

async function refreshMedia(track: Track, key: string): Promise<MediaSourceResult> {
  const target = safeMediaTarget(track.query);
  if (!target) {
    logger.warn("[MUSIC] Отклонён недопустимый адрес трека", normalizeTrackKey(track.query).slice(0, 100));
    return { ok: false, detail: "unsupported-url", code: "UNSUPPORTED_URL" };
  }
  count("music.media_resolve");
  const started = performance.now();
  const result = await runInResolveSlot(() => resolveAudioMedia(target), MEDIA_RESOLVE_TIMEOUT_MS, MEDIA_TIMEOUT);
  time("music.media_resolve", performance.now() - started);
  if (!result.ok) {
    logger.warn("[MUSIC] Не удалось получить медиа-URL", normalizeTrackKey(track.query).slice(0, 100), result.code, redactMediaUrl(result.message).slice(0, 200));
    return { ok: false, detail: redactMediaUrl(`${result.code}: ${result.message}`).slice(0, 300), code: result.code };
  }
  const audio = result.value;
  const headers = formatHeaders(audio);
  const expiresAt = formatExpiresAt(audio) ?? Date.now() + MEDIA_URL_TTL_MS;
  if (!isAllowedStreamUrl(audio.url)) {
    const host = URL.parse(audio.url)?.hostname ?? "invalid";
    logger.warn("[MUSIC] ytrust вернул URL недопустимого хоста", host);
    return { ok: false, detail: "resolved URL is not an allowed media host", code: "UNSAFE_URL" };
  }
  const duration = typeof audio.duration === "number" && audio.duration > 0 ? audio.duration : 0;
  const thumbnail = typeof audio.thumbnail === "string" && audio.thumbnail ? audio.thumbnail : undefined;
  const meta = {
    title: audio.title,
    ...buildMetaFields(duration, {
      thumbnail,
      mediaUrl: audio.url,
      mediaHeaders: headers,
      mediaUrlExpiresAt: expiresAt,
    }),
  };
  applyCachedMeta(track, meta);
  if (duration > MAX_DURATION_SECONDS) {
    return { ok: false, detail: "track is longer than the limit", code: "TOO_LONG" };
  }
  setMedia(track, audio.url, headers, expiresAt);
  cacheSingleMeta(key, meta);
  return { ok: true, source: { url: audio.url, ...(headers ? { headers } : {}) } };
}

export async function ensureFreshMediaUrl(track: Track, force = false): Promise<MediaSourceResult> {
  const key = normalizeTrackKey(track.query);
  if (!force) {
    const current = freshSource(track.mediaUrl, track.mediaHeaders, track.mediaUrlExpiresAt);
    if (current) return { ok: true, source: current };
    const cached = singleMeta.get(key);
    if (cached) {
      const cachedSource = freshSource(cached.mediaUrl, cached.mediaHeaders, cached.mediaUrlExpiresAt);
      if (cachedSource) {
        applyCachedMeta(track, cached);
        setMedia(track, cachedSource.url, cachedSource.headers, cached.mediaUrlExpiresAt!);
        return { ok: true, source: cachedSource };
      }
    }
  }
  const existing = mediaRefreshes.get(key);
  if (existing) {
    const result = await existing;
    if (result.ok) {
      const meta = singleMeta.get(key);
      if (meta) {
        applyCachedMeta(track, meta);
        if (meta.mediaUrlExpiresAt) setMedia(track, result.source.url, result.source.headers, meta.mediaUrlExpiresAt);
      }
    }
    return result;
  }
  const pending = refreshMedia(track, key).finally(() => { mediaRefreshes.delete(key); });
  mediaRefreshes.set(key, pending);
  return pending;
}
