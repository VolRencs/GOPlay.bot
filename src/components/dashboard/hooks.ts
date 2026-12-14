"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { stableJson } from "../../lib/json.ts";
import { useAsyncAction, useObjectUrl } from "./actions.ts";
import type { ApiResult } from "./api.ts";
import type { PanelFail, PanelNotify } from "./types.ts";

type PanelOutcome = { message?: string; tone?: "ok" | "warn" } | void;

let activeSaves = 0;
export const isSaveActive = (): boolean => activeSaves > 0;
export function trackSave<T>(promise: Promise<T>): Promise<T> {
  activeSaves++;
  return promise.finally(() => { activeSaves--; });
}

export function useMediaField(savedValue: string) {
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef(file);
  fileRef.current = file;
  const inputRef = useRef<HTMLInputElement>(null);
  const preview = useObjectUrl(file) || savedValue;
  const clear = () => { setFile(null); if (inputRef.current) inputRef.current.value = ""; };
  return { file, fileRef, setFile, inputRef, preview, clear };
}

type AsyncFetchOptions<T> = {
  request: (signal: AbortSignal) => Promise<ApiResult<T>>;
  onData: (data: T) => void;
};

type FetchError = { key: string; message: string };

function useAsyncFetch<T>(options: AsyncFetchOptions<T>, deps: readonly unknown[]) {
  const [errorState, setErrorState] = useState<FetchError | null>(null);
  const [loading, setLoading] = useState(true);
  const [generation, setGeneration] = useState(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const depsKey = stableJson(deps);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const options = optionsRef.current;
    setErrorState(null);
    setLoading(true);
    void options.request(controller.signal).then(
      result => {
        if (!active) return;
        setLoading(false);
        if (result.ok) options.onData(result.data);
        else setErrorState({ key: depsKey, message: result.error });
      },
      () => {
        if (active) { setLoading(false); setErrorState({ key: depsKey, message: "Не удалось загрузить данные." }); }
      },
    );
    return () => { active = false; controller.abort(); };
  }, [depsKey, generation]);
  const error = errorState?.key === depsKey ? errorState.message : null;
  return { error, loading, reload: useCallback(() => setGeneration(value => value + 1), []) };
}

export function useApiResource<T>(load: (signal: AbortSignal) => Promise<ApiResult<T>>, deps: readonly unknown[], initial: T) {
  const depsKey = stableJson(deps);
  const initialRef = useRef(initial);
  initialRef.current = initial;
  const [state, setState] = useState(() => ({ key: depsKey, data: initial }));
  const data = state.key === depsKey ? state.data : initialRef.current;
  const setData = useCallback((value: T | ((current: T) => T)) => {
    setState(current => {
      const base = current.key === depsKey ? current.data : initialRef.current;
      return { key: depsKey, data: typeof value === "function" ? (value as (current: T) => T)(base) : value };
    });
  }, [depsKey]);
  const { error, loading, reload } = useAsyncFetch<T>({ request: load, onData: setData }, deps);
  return { data, setData, error, loading, reload };
}

export { useAsyncFetch as useApiLoad };

export function usePanelAction(options: { onDone: PanelNotify; onError: PanelFail }) {
  const { busy, run: runAction } = useAsyncAction();
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const run = <T,>(request: () => Promise<ApiResult<T>>, done: (data: T) => PanelOutcome, reload?: () => void) =>
    runAction(() => trackSave((async () => {
      const result = await request();
      if (!result.ok) { optionsRef.current.onError(result.error); return false; }
      const outcome = done(result.data);
      if (outcome?.message) optionsRef.current.onDone(outcome.message, outcome.tone);
      reload?.();
      return true;
    })()));
  return { busy, run };
}

export function useConfigDraft<T>(initial: T | (() => T), initiallySaved: boolean, sortArrays = false) {
  const [state, setState] = useState(() => {
    const value = typeof initial === "function" ? (initial as () => T)() : initial;
    return { value, saved: initiallySaved ? value : null as T | null };
  });
  const { value, saved } = state;
  const setValue = (next: T | ((current: T) => T)) => setState(current => ({
    ...current,
    value: typeof next === "function" ? (next as (current: T) => T)(current.value) : next,
  }));
  const commit = (next: T) => setState({ value: next, saved: next });
  const markSaved = (next: T | ((current: T) => T)) => setState(current => {
    const base = current.saved ?? current.value;
    const saved = typeof next === "function" ? (next as (current: T) => T)(base) : next;
    return { ...current, saved };
  });
  const patch = (update: (current: T) => T) => setState(current => ({
    value: update(current.value),
    saved: current.saved === null ? null : update(current.saved),
  }));
  const reset = () => setState(current => current.saved === null ? current : { ...current, value: current.saved });
  return { value, setValue, saved, commit, markSaved, patch, reset, dirty: saved !== null && stableJson(value, sortArrays) !== stableJson(saved, sortArrays) };
}
