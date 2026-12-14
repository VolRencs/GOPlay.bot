export const MAX_JSON_BYTES = 1024 * 1024;
export const MAX_FORM_BYTES = 32 * 1024 * 1024;

export type ParsedContentLength =
  | { state: "missing" }
  | { state: "invalid" }
  | { state: "valid"; value: number };

// Content-Length is untrusted; read manually so chunked bodies cannot bypass the cap.
export function parseContentLength(request: Pick<Request, "headers">): ParsedContentLength {
  const header = request.headers.get("content-length");
  if (header === null) return { state: "missing" };
  const declared = Number(header);
  return Number.isSafeInteger(declared) && declared >= 0
    ? { state: "valid", value: declared }
    : { state: "invalid" };
}

export async function readJson<T>(request: Request): Promise<T | null> {
  const declared = parseContentLength(request);
  if (declared.state === "invalid" || (declared.state === "valid" && declared.value > MAX_JSON_BYTES)) return null;
  if (!request.body) return null;
  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_JSON_BYTES) { void reader.cancel(); return null; }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
  } catch { return null; }
}

export async function readJsonRecord(request: Request): Promise<Record<string, unknown> | null> {
  const body = await readJson<unknown>(request);
  return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
}

// Unified multipart/JSON parsing for routes that optionally carry files.
export async function readFormDataJson<T>(request: Request): Promise<{ form: FormData | null; data: T } | null> {
  try {
    if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() === "multipart/form-data") {
      const declared = parseContentLength(request);
      if (declared.state !== "valid" || declared.value > MAX_FORM_BYTES) return null;
      const form = await request.formData();
      const serialized = form.get("data");
      if (typeof serialized !== "string") return null;
      return { form, data: JSON.parse(serialized) as T };
    }
    const data = await readJson<T>(request);
    return data === null ? null : { form: null, data };
  } catch {
    return null;
  }
}
