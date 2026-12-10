"use client";

import { useCallback, useRef } from "react";
import { apiJson, apiSend } from "./api.ts";
import { trackSave, useApiLoad, useConfigDraft } from "./hooks.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.tsx";
import { useAsyncAction } from "./ui.tsx";
import { settingsEndpoint, type SettingsKey } from "#contracts/dashboard.ts";

type SettingsTabOptions<TGet, TValue> = {
  settingsKey: SettingsKey;
  initial: TValue;
  fromGet: (data: TGet) => TValue;
  toBody: (value: TValue) => unknown;
  afterSave?: (value: TValue, data: unknown) => TValue;
  loadError: string;
  saveError: string;
  savedMessage: string;
  sortArrays?: boolean;
};

export function useSettingsTab<TGet, TValue>(options: SettingsTabOptions<TGet, TValue>) {
  const { guildId, notify, fail } = useDashboard();
  const draft = useConfigDraft(options.initial, false, options.sortArrays);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  // Settings endpoints live in SETTINGS_ENDPOINTS; never derive API paths ad hoc.
  const endpoint = settingsEndpoint(guildId, options.settingsKey);

  const { error: loadError, reload } = useApiLoad<TGet>({
    request: signal => apiSend<TGet>(endpoint, { signal }, options.loadError),
    onData: data => draftRef.current.commit(optionsRef.current.fromGet(data)),
  }, [endpoint, options.loadError]);

  const save = useCallback(async (report = true): Promise<boolean> => {
    if (draftRef.current.saved === null) return false;
    return trackSave((async () => {
      const current = draftRef.current;
      const sent = await apiJson<{ unchanged?: boolean } & Record<string, unknown>>(endpoint, "PUT", optionsRef.current.toBody(current.value), optionsRef.current.saveError);
      if (!sent.ok) {
        fail(sent.error);
        return false;
      }
      const next = optionsRef.current.afterSave ? optionsRef.current.afterSave(current.value, sent.data) : current.value;
      if (draftRef.current.value === current.value) current.commit(next);
      else current.markSaved(next);
      if (report) notify(sent.data.unchanged ? "Изменений нет." : optionsRef.current.savedMessage);
      return true;
    })());
  }, [endpoint, fail, notify]);

  const { busy: saving, run } = useAsyncAction();
  const saveNow = useCallback(() => run(save), [run, save]);

  useRegisterChanges(options.settingsKey, { dirty: draft.dirty, save, discard: () => draftRef.current.reset() });

  return { ...draft, loadError, reload, save, saving, saveNow };
}
