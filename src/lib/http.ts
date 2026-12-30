import { ApiError } from "./json.ts";

export const MAX_JSON_BYTES = 1024 * 1024;
export const MAX_FORM_BYTES = 32 * 1024 * 1024;

type ParsedContentLength =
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
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of request.body) {
      size += chunk.byteLength;
      if (size > MAX_JSON_BYTES) return null;
      chunks.push(chunk);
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

export async function readJsonOrThrow<T>(request: Request, message = "Некорректный запрос."): Promise<T> {
  const data = await readJson<T>(request);
  if (data === null) throw new ApiError(400, message);
  return data;
}

export async function readJsonRecordOrThrow(request: Request, message = "Некорректный запрос."): Promise<Record<string, unknown>> {
  const data = await readJsonRecord(request);
  if (!data) throw new ApiError(400, message);
  return data;
}

export async function readFormDataJsonOrThrow<T>(request: Request, message = "Некорректный запрос."): Promise<{ form: FormData | null; data: T }> {
  const parsed = await readFormDataJson<T>(request);
  if (!parsed) throw new ApiError(400, message);
  return parsed;
}

// formData()/json() buffer the whole body before per-file limits, so reject early.
export function rejectOversized(request: Request, limitBytes = MAX_FORM_BYTES): void {
  const declared = parseContentLength(request);
  if (declared.state === "missing") throw new ApiError(411, "Не удалось определить размер запроса.");
  if (declared.state === "invalid") throw new ApiError(400, "Некорректный размер запроса.");
  if (declared.value > limitBytes) throw new ApiError(413, "Запрос слишком большой.");
}

export async function readFormDataOrThrow(request: Request, message = "Некорректный запрос."): Promise<FormData> {
  try {
    const declared = parseContentLength(request);
    if (declared.state === "invalid" || (declared.state === "valid" && declared.value > MAX_FORM_BYTES)) throw new ApiError(400, message);
    return await request.formData();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, message);
  }
}
