import { untrack } from "svelte";

let activeSaves = 0;
export const isSaveActive = (): boolean => activeSaves > 0;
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
  input = $state<HTMLInputElement | null>(null);

  setFile = (file: File | null): void => {
    if (file === this.file) return;
    if (this.url) URL.revokeObjectURL(this.url);
    this.file = file;
    this.url = file ? URL.createObjectURL(file) : "";
  };

  clear = (): void => {
    this.setFile(null);
    if (this.input) this.input.value = "";
  };

  dispose = (): void => {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = "";
  };
}

export function dismissOnOutside(
  node: HTMLElement,
  options: { open: () => boolean; onClose: () => void },
) {
  $effect(() => {
    if (!options.open()) return;
    const onPointerDown = (event: Event) => {
      if (!node.contains(event.target as Node)) untrack(options.onClose);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") untrack(options.onClose);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  });
}
