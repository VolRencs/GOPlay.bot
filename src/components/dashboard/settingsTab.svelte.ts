import { apiJson, apiSend } from "./api.ts";
import { createApiLoad, createConfigDraft } from "./hooks.svelte.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.svelte.ts";
import { trackSave } from "./actions.svelte.ts";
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

export function createSettingsTab<TGet, TValue>(options: SettingsTabOptions<TGet, TValue>) {
  const { guildId, notify, fail } = useDashboard();
  const draft = createConfigDraft<TValue>(options.initial, false, options.sortArrays);
  const endpoint = $derived(settingsEndpoint(guildId, options.settingsKey));

  const load = createApiLoad<TGet>({
    request: signal => apiSend<TGet>(endpoint, { signal }, options.loadError),
    onData: data => draft.commit(options.fromGet(data)),
  }, () => [endpoint, options.loadError]);

  const save = async (report = true): Promise<boolean> => {
    if (draft.saved === null) return false;
    return trackSave((async () => {
      const currentValue = draft.value;
      const sent = await apiJson<{ unchanged?: boolean } & Record<string, unknown>>(endpoint, "PUT", options.toBody(currentValue), options.saveError);
      if (!sent.ok) {
        fail(sent.error);
        return false;
      }
      const next = options.afterSave ? options.afterSave(currentValue, sent.data) : currentValue;
      if (draft.value === currentValue) draft.commit(next);
      else draft.markSaved(next);
      if (report) notify(sent.data.unchanged ? "Изменений нет." : options.savedMessage);
      return true;
    })());
  };

  useRegisterChanges(options.settingsKey, () => ({ dirty: draft.dirty, save, discard: () => draft.reset() }));

  return {
    get value() { return draft.value; },
    get saved() { return draft.saved; },
    get dirty() { return draft.dirty; },
    setValue: draft.setValue,
    commit: draft.commit,
    markSaved: draft.markSaved,
    patch: draft.patch,
    reset: draft.reset,
    get loadError() { return load.error; },
    reload: load.reload,
    save,
  };
}
