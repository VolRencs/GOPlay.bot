import { untrack } from "svelte";
import { stableJson } from "../../lib/json.ts";
import type { ApiResult } from "./api.ts";
import { createAsyncAction, trackSave } from "./actions.svelte.ts";
import type { PanelFail, PanelNotify } from "./types.ts";

type PanelOutcome = { message?: string; tone?: "ok" | "warn" } | void;

export function createApiLoad<T>(
  options: { request: (signal: AbortSignal) => Promise<ApiResult<T>>; onData: (data: T) => void },
  deps: () => readonly unknown[],
) {
  const depsKey = $derived(stableJson(deps()));
  let errorState = $state.raw<{ key: string; message: string } | null>(null);
  let loading = $state(true);
  let generation = $state(0);

  $effect(() => {
    const key = depsKey;
    void generation;
    let active = true;
    const controller = new AbortController();
    errorState = null;
    loading = true;
    void options.request(controller.signal).then(
      result => {
        if (!active) return;
        loading = false;
        if (result.ok) options.onData(result.data);
        else errorState = { key, message: result.error };
      },
      () => {
        if (active) { loading = false; errorState = { key, message: "Не удалось загрузить данные." }; }
      },
    );
    return () => { active = false; controller.abort(); };
  });

  return {
    get error() { return errorState && errorState.key === depsKey ? errorState.message : null; },
    get loading() { return loading; },
    reload: () => { generation++; },
  };
}

export function createApiResource<T>(
  request: (signal: AbortSignal) => Promise<ApiResult<T>>,
  deps: () => readonly unknown[],
  initial: T,
) {
  const depsKey = $derived(stableJson(deps()));
  let stored = $state.raw<{ key: string; data: T } | null>(null);
  let errorState = $state.raw<{ key: string; message: string } | null>(null);
  let loading = $state(true);
  let generation = $state(0);

  $effect(() => {
    const key = depsKey;
    void generation;
    let active = true;
    const controller = new AbortController();
    errorState = null;
    loading = true;
    void request(controller.signal).then(
      result => {
        if (!active) return;
        loading = false;
        if (result.ok) stored = { key, data: result.data };
        else errorState = { key, message: result.error };
      },
      () => {
        if (active) { loading = false; errorState = { key, message: "Не удалось загрузить данные." }; }
      },
    );
    return () => { active = false; controller.abort(); };
  });

  const setData = (value: T | ((current: T) => T)): void => {
    const key = untrack(() => depsKey);
    const base = stored && stored.key === key ? stored.data : untrack(() => initial);
    const next = typeof value === "function" ? (value as (current: T) => T)(base) : value;
    stored = { key, data: next };
  };

  return {
    get data(): T { return stored && stored.key === depsKey ? stored.data : initial; },
    setData,
    get error() { return errorState && errorState.key === depsKey ? errorState.message : null; },
    get loading() { return loading; },
    reload: () => { generation++; },
  };
}

export function createPanelAction(options: { onDone: PanelNotify; onError: PanelFail }) {
  const action = createAsyncAction();
  const run = <T,>(
    request: () => Promise<ApiResult<T>>,
    done: (data: T) => PanelOutcome,
    reload?: () => void,
  ) => action.run(() => trackSave((async () => {
    const result = await request();
    if (!result.ok) { options.onError(result.error); return false; }
    const outcome = done(result.data);
    if (outcome?.message) options.onDone(outcome.message, outcome.tone);
    reload?.();
    return true;
  })()));
  return { get busy() { return action.busy; }, run };
}

export function createConfigDraft<T>(initial: T | (() => T), initiallySaved: boolean, sortArrays = false) {
  let value = $state.raw<T>(typeof initial === "function" ? (initial as () => T)() : initial) as T;
  let saved = $state.raw<T | null>(initiallySaved ? value : null);
  const dirty = $derived(saved !== null && stableJson(value, sortArrays) !== stableJson(saved, sortArrays));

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
