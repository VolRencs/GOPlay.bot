import { getContext, setContext, untrack } from "svelte";
import { apiSend } from "./api.ts";
import { createApiLoad } from "./hooks.svelte.ts";
import { isSaveActive } from "./actions.svelte.ts";
import type { PanelFail, PanelNotify, ResourcesGet } from "./types.ts";
import { guildEndpoint } from "#contracts/dashboard.ts";

export type ChangeEntry = { dirty: boolean; save: (report?: boolean) => Promise<boolean>; discard: () => void };

type Toast = { id: number; text: string; tone: "ok" | "warn" | "error" };

const DASHBOARD_KEY = Symbol("dashboard");

export type DashboardState = ReturnType<typeof createDashboardState>;

export function createDashboardState(guildId: string) {
  let resources = $state.raw<ResourcesGet | null>(null);
  let toasts = $state<Toast[]>([]);
  const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
  let toastSeq = 0;
  let changesVersion = $state(0);
  const changes = new Map<string, () => ChangeEntry>();
  let savingAll = false;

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
    toasts = [...toasts.slice(-3), { id, text, tone }];
    const timer = setTimeout(() => dismissToast(id), tone === "error" ? 12_000 : tone === "warn" ? 8_000 : 4_500);
    toastTimers.set(id, timer);
  }

  const notify: PanelNotify = (message, tone) => pushToast(message, tone ?? "ok");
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
    changesVersion++;
    return () => {
      untrack(() => {
        if (changes.get(key) === entry) changes.delete(key);
        changesVersion++;
      });
    };
  }

  const isDirty = $derived.by(() => {
    void changesVersion;
    for (const entry of changes.values()) if (entry().dirty) return true;
    return false;
  });

  async function saveAll(): Promise<boolean> {
    if (savingAll) return false;
    if (isSaveActive()) { notify("Дождитесь завершения текущего сохранения.", "warn"); return false; }
    savingAll = true;
    try {
      let ok = true;
      let hadDirty = false;
      for (const entryFn of [...changes.values()]) {
        const entry = entryFn();
        if (!entry.dirty) continue;
        hadDirty = true;
        ok = await entry.save(false) && ok;
      }
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      const clean = [...changes.values()].every(entryFn => !entryFn().dirty);
      changesVersion++;
      if (ok && hadDirty && clean) notify("Все изменения сохранены.");
      return ok && clean;
    } finally {
      savingAll = false;
    }
  }

  function discardAll(): void {
    if (savingAll || isSaveActive()) { notify("Дождитесь завершения текущего сохранения.", "warn"); return; }
    for (const entryFn of [...changes.values()]) entryFn().discard();
    changesVersion++;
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

export function setDashboardContext(state: DashboardState): void {
  setContext(DASHBOARD_KEY, state);
}

export function useDashboard(): DashboardState {
  const value = getContext<DashboardState | undefined>(DASHBOARD_KEY);
  if (!value) throw new Error("useDashboard must be used inside DashboardProvider");
  return value;
}

export function useRegisterChanges(key: string, entry: () => ChangeEntry): void {
  const dash = useDashboard();
  $effect(() => untrack(() => dash.registerChanges(key, entry)));
}
