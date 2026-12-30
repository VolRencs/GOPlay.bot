import { createContext, getAbortSignal, untrack } from "svelte";
import { beforeNavigate, goto } from "$app/navigation";
import { SvelteMap } from "svelte/reactivity";
import { safeJson, stableJson } from "../../lib/json.ts";
import { guildEndpoint, settingsEndpoint, type LangCode, type SettingsKey } from "#contracts/dashboard.ts";
import { welcomeDefaults, type WelcomeDto } from "#contracts/welcome.ts";
import { parseImageConfig } from "../../lib/welcome.ts";
import { levelDefaultsDto, normalize as normalizeLevels, type LevelsDto } from "#contracts/levels.ts";
import { musicDefaults, normalize as normalizeMusic, type MusicDto } from "#contracts/music.ts";
import { loggingDefaults, fromDto as fromLoggingDto, type LoggingDto } from "#contracts/logging.ts";
import { defaultAchievementsSettings, normalizeAchievementsSettings, type AchievementsSettingsDto } from "#contracts/achievements.ts";
import type { TempchannelsDto } from "#contracts/tempchannels.ts";
import type { AutoroleDto } from "#contracts/roles.ts";
import { apiJson, apiSend, type ApiResult } from "./api.ts";
import type { ResourcesGet } from "#contracts/dashboard.ts";

type PanelNotify = (message: string, tone?: "ok" | "warn") => void;
type PanelFail = (message: string) => void;

let activeSaves = 0;
const isSaveActive = (): boolean => activeSaves > 0;
export function trackSave<T>(promise: Promise<T>): Promise<T> {
  activeSaves++;
  return promise.finally(() => { activeSaves--; });
}

export function createAsyncAction() {
  let busy = $state(false);
  let pending = false;
  return {
    get busy() { return busy; },
    async run<T>(action: () => Promise<T> | T): Promise<T | undefined> {
      if (pending) return undefined;
      pending = true;
      busy = true;
      try { return await action(); } finally { pending = false; busy = false; }
    },
  };
}

export function createObjectUrl(source: () => File | null) {
  let url = $state("");
  $effect(() => {
    const file = source();
    if (!file) { url = ""; return; }
    const next = URL.createObjectURL(file);
    url = next;
    return () => URL.revokeObjectURL(next);
  });
  return {
    get url() { return url; },
  };
}

export function mediaPreview(media: MediaField, savedValue: string): string {
  return media.url || savedValue;
}

export class MediaField {
  file = $state<File | null>(null);
  url = $state("");

  setFile = (file: File | null): void => {
    if (file === this.file) return;
    if (this.url) URL.revokeObjectURL(this.url);
    this.file = file;
    this.url = file ? URL.createObjectURL(file) : "";
  };

  clear = (): void => {
    this.setFile(null);
  };

  dispose = (): void => {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = "";
  };
}

export const clearSessionDraft = (key: string): void => {
  try { sessionStorage.removeItem(key); } catch { /* ignore */ }
};

const writeSessionDraft = (key: string, value: unknown) => {
  try { sessionStorage.setItem(key, JSON.stringify(value, (_key, item) => item instanceof File ? undefined : item)); } catch { /* ignore */ }
};

function createSessionDraft(key: string, enabled: () => boolean, deps: () => readonly unknown[], value: () => unknown): void {
  let wasDirty = false;

  $effect(() => {
    const active = enabled();
    deps();
    if (!active) {
      if (wasDirty) {
        wasDirty = false;
        clearSessionDraft(key);
      }
      return;
    }
    wasDirty = true;
    const timer = setTimeout(() => { writeSessionDraft(key, untrack(value)); }, 400);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    const draftKey = key;
    return () => {
      if (wasDirty) writeSessionDraft(draftKey, untrack(value));
    };
  });
}

function createSessionDraftRestore(key: string, apply: (saved: Record<string, unknown>) => void): void {
  $effect(() => {
    const draftKey = key;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(draftKey);
    } catch {
      return;
    }
    if (!raw) return;
    const saved = safeJson<Record<string, unknown>>(raw, {});
    if (typeof saved !== "object" || Array.isArray(saved)) return;
    untrack(() => apply(saved));
  });
}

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

type PagedData<T> = { items: T[]; total?: number; hasMore?: boolean };

type ConfigDraft<T> = ReturnType<typeof createConfigDraft<T>>;

export function createDraftEditor<TState, TItem extends { id: number | string }>(options: {
  draft: ConfigDraft<TState>;
  key: string;
  enabled: () => boolean;
  dirty: () => boolean;
  deps: () => readonly unknown[];
  value: () => unknown;
  empty: () => TState;
  fromItem: (item: TItem) => TState;
  items: () => readonly TItem[];
  idOf: (state: TState) => TItem["id"] | null | undefined;
  restore: (saved: Record<string, unknown>, current: TState) => { value: TState; pendingId?: TItem["id"] } | null;
  clearFiles?: () => void;
  onEdit?: () => void;
  ready?: () => boolean;
  hasMore?: () => boolean;
  loadMore?: () => void;
}) {
  const draft = options.draft;
  let pendingId = $state<TItem["id"] | null>(null);
  let autoLoadedCount = -1;

  createSessionDraft(options.key, () => options.enabled() && options.dirty(), options.deps, options.value);
  createSessionDraftRestore(options.key, saved => {
    const restored = options.restore(saved, draft.value);
    if (!restored) return;
    if (restored.pendingId !== undefined) pendingId = restored.pendingId;
    draft.setValue(restored.value);
  });

  $effect(() => {
    const id = pendingId;
    if (id === null) return;
    if (options.idOf(draft.value) !== id) { pendingId = null; return; }
    const items = options.items();
    const item = items.find(entry => entry.id === id);
    if (item) {
      draft.markSaved(options.fromItem(item));
      pendingId = null;
      autoLoadedCount = -1;
      return;
    }
    if (!(options.ready?.() ?? true)) return;
    if (options.hasMore?.() && items.length !== autoLoadedCount) {
      autoLoadedCount = items.length;
      options.loadMore?.();
      return;
    }
    autoLoadedCount = -1;
    pendingId = null;
    draft.commit(options.empty());
    options.clearFiles?.();
    clearSessionDraft(options.key);
  });

  async function edit(item: TItem): Promise<void> {
    if (!(await confirmDiscard(options.dirty()))) return;
    pendingId = null;
    clearSessionDraft(options.key);
    draft.commit(options.fromItem(item));
    options.clearFiles?.();
    options.onEdit?.();
  }

  async function reset(force = false): Promise<void> {
    if (!force && !(await confirmDiscard(options.dirty()))) return;
    pendingId = null;
    draft.commit(options.empty());
    options.clearFiles?.();
    clearSessionDraft(options.key);
  }

  function restoreSaved(): void {
    pendingId = null;
    draft.reset();
    options.clearFiles?.();
    clearSessionDraft(options.key);
  }

  return { edit, reset, restoreSaved };
}

export function createPagedResource<T>(options: {
  deps: () => readonly unknown[];
  load: (offset: number, signal?: AbortSignal) => Promise<ApiResult<PagedData<T>>>;
  onMoreError?: (message: string) => void;
}) {
  const depsKey = $derived(stableJson(options.deps()));
  let state = $state.raw<{ key: string; data: PagedData<T> | null }>({ key: "", data: null });
  let errorState = $state.raw<{ key: string; message: string } | null>(null);
  let loadingState = $state.raw<{ key: string; value: boolean }>({ key: "", value: true });
  const action = createAsyncAction();
  let controller: AbortController | null = null;
  let generation = 0;

  const items = $derived(state.key === depsKey ? state.data?.items ?? null : null);
  const total = $derived(state.key === depsKey ? state.data?.total ?? 0 : 0);
  const hasMore = $derived(state.key === depsKey ? state.data?.hasMore ?? false : false);
  const error = $derived(errorState && errorState.key === depsKey ? errorState.message : null);
  const loading = $derived(loadingState.key !== depsKey || loadingState.value);

  async function loadPages(targetCount: number): Promise<void> {
    const key = depsKey;
    const current = ++generation;
    controller?.abort();
    const next = new AbortController();
    controller = next;
    errorState = null;
    loadingState = { key, value: true };
    let first: ApiResult<PagedData<T>>;
    try { first = await options.load(0, next.signal); }
    catch {
      if (current !== generation || next.signal.aborted) return;
      loadingState = { key, value: false };
      errorState = { key, message: "Не удалось загрузить данные." };
      return;
    }
    if (current !== generation || next.signal.aborted) return;
    if (!first.ok) {
      loadingState = { key, value: false };
      errorState = { key, message: first.error };
      return;
    }
    const collected = [...first.data.items];
    let nextTotal = first.data.total;
    let nextHasMore = first.data.hasMore ?? false;
    while (collected.length < targetCount && nextHasMore) {
      let page: ApiResult<PagedData<T>>;
      try { page = await options.load(collected.length, next.signal); }
      catch {
        if (current !== generation || next.signal.aborted) return;
        errorState = { key, message: "Не удалось загрузить данные." };
        break;
      }
      if (current !== generation || next.signal.aborted) return;
      if (!page.ok) {
        errorState = { key, message: page.error };
        break;
      }
      collected.push(...page.data.items);
      nextTotal = page.data.total ?? nextTotal;
      nextHasMore = page.data.hasMore ?? false;
      if (!page.data.items.length) break;
    }
    state = { key, data: { items: collected, ...(nextTotal !== undefined ? { total: nextTotal } : {}), hasMore: nextHasMore } };
    loadingState = { key, value: false };
  }

  $effect(() => {
    void depsKey;
    void loadPages(0);
    return () => {
      generation++;
      controller?.abort();
      controller = null;
    };
  });

  function reload(): void {
    void loadPages(untrack(() => items?.length ?? 0));
  }

  const loadMore = () => {
    if (loading || !hasMore) return;
    void action.run(async () => {
      const key = untrack(() => depsKey);
      const offset = untrack(() => items?.length ?? 0);
      const next = new AbortController();
      controller?.abort();
      controller = next;
      let result: ApiResult<PagedData<T>>;
      try { result = await options.load(offset, next.signal); }
      catch {
        if (!next.signal.aborted) options.onMoreError?.("Не удалось загрузить данные.");
        return;
      }
      if (next.signal.aborted) return;
      if (!result.ok) { options.onMoreError?.(result.error); return; }
      if (state.key !== key || !state.data) return;
      const nextTotal = result.data.total ?? state.data.total;
      state = {
        key,
        data: {
          items: [...state.data.items, ...result.data.items],
          ...(nextTotal !== undefined ? { total: nextTotal } : {}),
          hasMore: result.data.hasMore ?? false,
        },
      };
    });
  };

  return {
    get items() { return items; },
    get total() { return total; },
    get hasMore() { return hasMore; },
    get error() { return error; },
    get loading() { return loading; },
    reload,
    loadMore,
    get busyMore() { return action.busy; },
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

type SettingsValueMap = {
  achievements: AchievementsSettingsDto;
  autorole: AutoroleDto;
  lang: LangCode;
  levels: LevelsDto;
  logging: LoggingDto;
  music: MusicDto;
  tempchannels: TempchannelsDto;
  welcome: WelcomeDto;
};

type SettingsTab<T> = {
  readonly value: T;
  readonly saved: T | null;
  readonly dirty: boolean;
  setValue: (next: T | ((current: T) => T)) => void;
  patch: (update: (current: T) => T) => void;
  readonly loadError: string | null;
  reload: () => void;
  save: (report?: boolean) => Promise<boolean>;
};

function createSettingsTabWith<TGet, TValue>(options: SettingsTabOptions<TGet, TValue>): SettingsTab<TValue> {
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
    patch: draft.patch,
    get loadError() { return load.error; },
    reload: load.reload,
    save,
  };
}

type SettingsClientConfig = {
  [K in SettingsKey]: SettingsTabOptions<unknown, SettingsValueMap[K]>;
};

const SETTINGS_CLIENT: SettingsClientConfig = {
  achievements: {
    settingsKey: "achievements",
    initial: normalizeAchievementsSettings(defaultAchievementsSettings),
    fromGet: data => normalizeAchievementsSettings(data as AchievementsSettingsDto),
    toBody: value => normalizeAchievementsSettings(value),
    afterSave: value => normalizeAchievementsSettings(value),
    loadError: "Не удалось загрузить настройки достижений.",
    saveError: "Не удалось сохранить настройки достижений.",
    savedMessage: "Настройки достижений сохранены.",
  },
  autorole: {
    settingsKey: "autorole",
    initial: { enabled: false, roleId: null },
    fromGet: data => data as AutoroleDto,
    toBody: value => value,
    loadError: "Не удалось загрузить автороль.",
    saveError: "Не удалось сохранить автороль.",
    savedMessage: "Автороль при входе сохранена.",
  },
  lang: {
    settingsKey: "lang",
    initial: "ru",
    fromGet: data => (data as { lang: LangCode }).lang,
    toBody: lang => ({ lang }),
    loadError: "Не удалось загрузить язык бота.",
    saveError: "Не удалось сохранить язык бота.",
    savedMessage: "Язык сообщений бота сохранён.",
  },
  levels: {
    settingsKey: "levels",
    initial: { settings: { ...levelDefaultsDto, ignoredChannelIds: [], ignoredRoleIds: [] }, rewards: [] },
    fromGet: data => normalizeLevels(data as LevelsDto),
    toBody: normalizeLevels,
    afterSave: value => normalizeLevels(value),
    loadError: "Не удалось загрузить настройки уровней.",
    saveError: "Не удалось сохранить настройки уровней.",
    savedMessage: "Настройки уровней сохранены.",
    sortArrays: true,
  },
  logging: {
    settingsKey: "logging",
    initial: loggingDefaults,
    fromGet: data => fromLoggingDto(data as LoggingDto),
    toBody: dto => ({ channelId: dto.channelId, categories: { ...dto.categories } }),
    loadError: "Не удалось загрузить настройки логов.",
    saveError: "Не удалось сохранить настройки логов.",
    savedMessage: "Настройки логов сохранены.",
  },
  music: {
    settingsKey: "music",
    initial: musicDefaults,
    fromGet: data => normalizeMusic(data as MusicDto),
    toBody: value => value,
    afterSave: value => normalizeMusic(value as MusicDto),
    loadError: "Не удалось загрузить настройки музыки.",
    saveError: "Не удалось сохранить настройки музыки.",
    savedMessage: "Настройки музыки сохранены.",
    sortArrays: true,
  },
  tempchannels: {
    settingsKey: "tempchannels",
    initial: { presets: [] },
    fromGet: data => ({ presets: (data as TempchannelsDto).presets }),
    toBody: value => ({ presets: value.presets }),
    afterSave: (_value, data) => ({ presets: (data as TempchannelsDto).presets }),
    loadError: "Не удалось загрузить временные каналы.",
    saveError: "Не удалось сохранить временные каналы.",
    savedMessage: "Настройки временных каналов сохранены.",
    sortArrays: true,
  },
  welcome: {
    settingsKey: "welcome",
    initial: { ...welcomeDefaults },
    fromGet: data => data as WelcomeDto,
    toBody: value => value,
    afterSave: value => ({ ...value, imageConfig: parseImageConfig(value.imageConfig) }),
    loadError: "Не удалось загрузить настройки приветствия.",
    saveError: "Не удалось сохранить настройки приветствия.",
    savedMessage: "Настройки приветствия и прощания сохранены.",
  },
};

export function createSettingsTab<K extends SettingsKey>(key: K): SettingsTab<SettingsValueMap[K]> {
  return createSettingsTabWith(SETTINGS_CLIENT[key]);
}

type ChangeEntry = { dirty: boolean; save: (report?: boolean) => Promise<boolean>; discard: () => void };

type Toast = { id: number; text: string; tone: "ok" | "warn" | "error" };

type DashboardState = ReturnType<typeof createDashboardState>;
const [getDashboard, setDashboard] = createContext<DashboardState>();

export function createDashboardState(guildId: string) {
  let resources = $state.raw<ResourcesGet | null>(null);
  let toasts = $state.raw<Toast[]>([]);
  const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
  let toastSeq = 0;
  const changes = new SvelteMap<string, () => ChangeEntry>();
  let savingAll = false;
  let saveAllWarned = false;

  $effect(() => () => {
    for (const timer of toastTimers.values()) clearTimeout(timer);
    toastTimers.clear();
  });

  function dismissToast(id: number): void {
    toasts = toasts.filter(item => item.id !== id);
    const timer = toastTimers.get(id);
    if (timer) { clearTimeout(timer); toastTimers.delete(id); }
  }

  function pushToast(text: string, tone: Toast["tone"]): void {
    if (!text) return;
    const id = ++toastSeq;
    const next = [...toasts.slice(-3), { id, text, tone }];
    const kept = new Set(next.map(item => item.id));
    for (const item of toasts) {
      if (kept.has(item.id)) continue;
      const timer = toastTimers.get(item.id);
      if (timer) clearTimeout(timer);
      toastTimers.delete(item.id);
    }
    toasts = next;
    const timer = setTimeout(() => dismissToast(id), tone === "error" ? 12_000 : tone === "warn" ? 8_000 : 4_500);
    toastTimers.set(id, timer);
  }

  const notify: PanelNotify = (message, tone) => {
    const resolved = tone ?? "ok";
    if (savingAll && resolved === "warn") saveAllWarned = true;
    pushToast(message, resolved);
  };
  const fail: PanelFail = message => pushToast(message, "error");

  const resourceLoad = createApiLoad<ResourcesGet>({
    request: signal => apiSend<ResourcesGet>(
      guildEndpoint(guildId, "resources"),
      { signal },
      "Не удалось загрузить настройки. Проверьте вход в Discord и доступ бота к серверу.",
    ),
    onData: data => { resources = data; },
  }, () => [guildId]);

  function registerChanges(key: string, entry: () => ChangeEntry): () => void {
    changes.set(key, entry);
    return () => {
      untrack(() => {
        if (changes.get(key) === entry) changes.delete(key);
      });
    };
  }

  const isDirty = $derived.by(() => {
    for (const entry of changes.values()) if (entry().dirty) return true;
    return false;
  });

  async function saveAll(): Promise<boolean> {
    if (savingAll) return false;
    if (isSaveActive()) { notify("Дождитесь завершения текущего сохранения.", "warn"); return false; }
    savingAll = true;
    saveAllWarned = false;
    try {
      let ok = true;
      let hadDirty = false;
      for (const entryFn of [...changes.values()]) {
        const entry = entryFn();
        if (!entry.dirty) continue;
        hadDirty = true;
        ok = await entry.save(false) && ok;
      }
      const clean = [...changes.values()].every(entryFn => !entryFn().dirty);
      if (ok && hadDirty && clean && !saveAllWarned) notify("Все изменения сохранены.");
      return ok && clean;
    } finally {
      savingAll = false;
      saveAllWarned = false;
    }
  }

  function discardAll(): void {
    if (savingAll || isSaveActive()) { notify("Дождитесь завершения текущего сохранения.", "warn"); return; }
    for (const entryFn of [...changes.values()]) entryFn().discard();
  }

  return {
    guildId,
    get resources() { return resources; },
    get resourcesError() { return resourceLoad.error; },
    reloadResources: resourceLoad.reload,
    notify, fail,
    get isDirty() { return isDirty; },
    saveAll, discardAll, registerChanges,
    get toasts() { return toasts; },
    dismissToast,
  };
}

export const setDashboardContext = setDashboard;
export const useDashboard = getDashboard;

export function useRegisterChanges(key: string, entry: () => ChangeEntry): void {
  const dash = useDashboard();
  $effect(() => untrack(() => dash.registerChanges(key, entry)));
}

type LeaveGuardOptions = {
  isDirty: () => boolean;
  message: string;
  confirmLabel?: string;
  mode?: "nudge" | "confirm";
  onBeforeBlock?: () => void;
  onBlocked?: () => void;
};

/** Shared beforeNavigate guard for pages with unsaved changes. */
export function createLeaveGuard(options: LeaveGuardOptions) {
  const mode = options.mode ?? "confirm";
  let allowLeave = false;
  let confirmingLeave = false;
  let leaveTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  $effect(() => () => {
    destroyed = true;
    if (leaveTimer !== null) clearTimeout(leaveTimer);
  });

  function allowNextNavigation(): void {
    allowLeave = true;
    if (leaveTimer !== null) clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      allowLeave = false;
      leaveTimer = null;
    }, 1_500);
  }

  function cancelAllowNext(): void {
    allowLeave = false;
    if (leaveTimer !== null) {
      clearTimeout(leaveTimer);
      leaveTimer = null;
    }
  }

  beforeNavigate(navigation => {
    if (allowLeave) { allowLeave = false; return; }
    if (navigation.shallow) return;
    options.onBeforeBlock?.();
    if (!options.isDirty()) return;
    navigation.cancel();
    if (navigation.type === "leave") return;
    if (mode === "nudge" && navigation.type !== "popstate") { options.onBlocked?.(); return; }
    if (confirmingLeave) return;
    if (navigation.type === "popstate") {
      const delta = navigation.delta;
      if (!Number.isInteger(delta) || delta === 0) { options.onBlocked?.(); return; }
      confirmingLeave = true;
      void confirmAction(options.message, options.confirmLabel ?? "Покинуть", "danger").then(confirmed => {
        confirmingLeave = false;
        if (destroyed) return;
        if (!confirmed) { options.onBlocked?.(); return; }
        allowNextNavigation();
        window.history.go(delta);
      });
      return;
    }
    const target = navigation.to?.url;
    if (!target) return;
    confirmingLeave = true;
    void confirmAction(options.message, options.confirmLabel ?? "Покинуть", "danger").then(confirmed => {
      confirmingLeave = false;
      if (destroyed) return;
      if (!confirmed) { options.onBlocked?.(); return; }
      allowNextNavigation();
      void goto(target).catch(() => cancelAllowNext());
    });
  });

  return { allowNextNavigation, cancelAllowNext };
}

type ConfirmTone = "default" | "danger";

type ConfirmItem = { message: string; confirmLabel: string; tone: ConfirmTone; resolve: (ok: boolean) => void };

let queue = $state.raw<ConfirmItem[]>([]);

export const confirmState = {
  get queue() { return queue; },
};

export function confirmAction(message: string, confirmLabel: string, tone: ConfirmTone = "default"): Promise<boolean> {
  return new Promise(resolve => {
    queue = [...queue, { message, confirmLabel, tone, resolve }];
  });
}

export function closeConfirm(current: ConfirmItem, ok: boolean): void {
  queue = queue.filter(item => item !== current);
  current.resolve(ok);
}

export function clearConfirms(): void {
  const pending = queue;
  queue = [];
  for (const item of pending) item.resolve(false);
}

async function confirmDiscard(dirty: boolean): Promise<boolean> {
  return !dirty || confirmAction("Несохранённые изменения будут потеряны. Сбросить их?", "Сбросить", "danger");
}
