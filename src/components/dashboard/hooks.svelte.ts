import { getAbortSignal, untrack } from "svelte";
import { stableJson } from "../../lib/json.ts";
import type { ApiResult } from "./api.ts";
import { createAsyncAction, trackSave } from "./actions.svelte.ts";
import type { PanelFail, PanelNotify } from "./types.ts";

type PanelOutcome = { message?: string; tone?: "ok" | "warn" } | void;

function createApiRequest<T>(
  request: (signal: AbortSignal) => Promise<ApiResult<T>>,
  deps: () => readonly unknown[],
  onData: (data: T, key: string) => void,
  onLoading?: (loading: boolean, key: string) => void,
) {
  const depsKey = $derived(stableJson(deps()));
  let errorState = $state.raw<{ key: string; message: string } | null>(null);
  let generation = $state(0);

  $effect(() => {
    const key = depsKey;
    void generation;
    const signal = getAbortSignal();
    errorState = null;
    onLoading?.(true, key);
    void request(signal).then(
      result => {
        if (signal.aborted) return;
        onLoading?.(false, key);
        if (result.ok) onData(result.data, key);
        else errorState = { key, message: result.error };
      },
      () => {
        if (signal.aborted) return;
        onLoading?.(false, key);
        errorState = { key, message: "Не удалось загрузить данные." };
      },
    );
  });

  return {
    get key() { return depsKey; },
    get error() { return errorState && errorState.key === depsKey ? errorState.message : null; },
    reload: () => { generation++; },
  };
}

export function createApiLoad<T>(
  options: { request: (signal: AbortSignal) => Promise<ApiResult<T>>; onData: (data: T) => void },
  deps: () => readonly unknown[],
) {
  const load = createApiRequest(options.request, deps, options.onData);
  return { get error() { return load.error; }, reload: load.reload };
}

export function createApiResource<T>(
  request: (signal: AbortSignal) => Promise<ApiResult<T>>,
  deps: () => readonly unknown[],
  initial: T,
) {
  let stored = $state.raw<{ key: string; data: T } | null>(null);
  let loadingState = $state.raw<{ key: string; value: boolean }>({ key: "", value: true });
  const load = createApiRequest(request, deps, (data, key) => { stored = { key, data }; }, (value, key) => { loadingState = { key, value }; });

  const setData = (value: T | ((current: T) => T)): void => {
    const key = untrack(() => load.key);
    const base = stored && stored.key === key ? stored.data : untrack(() => initial);
    const next = typeof value === "function" ? (value as (current: T) => T)(base) : value;
    stored = { key, data: next };
  };

  return {
    get data(): T { return stored && stored.key === load.key ? stored.data : initial; },
    setData,
    get error() { return load.error; },
    get loading() { return loadingState.key === load.key ? loadingState.value : true; },
    reload: load.reload,
  };
}

export function createPanelAction(options: { onDone: PanelNotify; onError: PanelFail }) {
  const action = createAsyncAction();
  const run = <T,>(
    request: () => Promise<ApiResult<T>>,
    done: (data: T) => PanelOutcome,
    reload?: () => void | Promise<void>,
  ) => action.run(() => trackSave((async () => {
    const result = await request();
    if (!result.ok) { options.onError(result.error); return false; }
    const outcome = done(result.data);
    if (outcome?.message) options.onDone(outcome.message, outcome.tone);
    try {
      await reload?.();
    } catch {
      options.onError("Сохранено, но не удалось обновить список. Обновите страницу.");
    }
    return true;
  })()));
  return { get busy() { return action.busy; }, run };
}

export function createConfigDraft<T>(initial: T | (() => T), initiallySaved: boolean, sortArrays = false) {
  const initialValue = (typeof initial === "function" ? (initial as () => T)() : initial) as T;
  let value = $state.raw<T>(initialValue);
  let saved = $state.raw<T | null>(initiallySaved ? initialValue : null);
  const valueJson = $derived(stableJson(value, sortArrays));
  const savedJson = $derived(saved === null ? null : stableJson(saved, sortArrays));
  const dirty = $derived(savedJson !== null && valueJson !== savedJson);

  const setValue = (next: T | ((current: T) => T)): void => {
    value = typeof next === "function" ? (next as (current: T) => T)(value) : next;
  };
  const commit = (next: T): void => {
    value = next;
    saved = next;
  };
  const markSaved = (next: T | ((current: T) => T)): void => {
    const base = saved ?? value;
    saved = typeof next === "function" ? (next as (current: T) => T)(base) : next;
  };
  const patch = (update: (current: T) => T): void => {
    value = update(value);
    if (saved !== null) saved = update(saved);
  };
  const reset = (): void => {
    if (saved !== null) value = saved;
  };

  return {
    get value() { return value; },
    get saved() { return saved; },
    get dirty() { return dirty; },
    setValue, commit, markSaved, patch, reset,
  };
}
