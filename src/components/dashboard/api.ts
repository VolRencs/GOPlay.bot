type ApiError = { error?: unknown };

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function apiErrorMessage(response: Response, fallback: string): Promise<string> {
  const data: unknown = await response.json().catch(() => null);
  const error = data && typeof data === "object" && "error" in data ? (data as ApiError).error : undefined;
  return typeof error === "string" && error ? error : fallback;
}

function redirectOnUnauthorized(status: number): void {
  if (status === 401) window.location.assign("/login");
}

async function request<T>(url: string, init: RequestInit, failMessage: string): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    return { ok: false, error: timedOut ? "Сервер не ответил вовремя." : "Нет соединения с сервером." };
  }
  if (!response.ok) {
    redirectOnUnauthorized(response.status);
    return { ok: false, error: await apiErrorMessage(response, failMessage) };
  }
  try {
    return { ok: true, data: await response.json() as T };
  } catch {
    return { ok: false, error: "Сервер вернул некорректный ответ." };
  }
}

const REQUEST_TIMEOUT_MS = 30_000;

export function apiGet<T>(url: string, signal?: AbortSignal): Promise<ApiResult<T>> {
  return apiSend<T>(url, signal ? { signal } : {}, "Не удалось загрузить данные.");
}

export function apiSend<T>(url: string, init: RequestInit, failMessage: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<ApiResult<T>> {
  const method = (init.method ?? "GET").toUpperCase();
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const timedInit = { ...init, signal };
  return request<T>(url, method === "GET" ? { cache: "no-store", ...timedInit } : timedInit, failMessage);
}

export function apiUpload<T>(url: string, body: FormData, failMessage: string): Promise<ApiResult<T>> {
  return apiSend<T>(url, { method: "POST", body }, failMessage, 60_000);
}

export function apiJson<T>(url: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body: unknown, failMessage: string): Promise<ApiResult<T>> {
  return apiSend<T>(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, failMessage);
}
