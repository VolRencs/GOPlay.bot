import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { Readable } from "node:stream";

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
