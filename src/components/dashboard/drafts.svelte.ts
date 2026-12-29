import { untrack } from "svelte";
import { safeJson } from "../../lib/json.ts";
import type { EmbedField } from "./types.ts";

export const clearSessionDraft = (key: string): void => {
  try { sessionStorage.removeItem(key); } catch { /* ignore */ }
};

const writeSessionDraft = (key: string, value: unknown) => {
  try { sessionStorage.setItem(key, JSON.stringify(value, (_key, item) => item instanceof File ? undefined : item)); } catch { /* ignore */ }
};

export function createSessionDraft(key: string, enabled: () => boolean, deps: () => readonly unknown[], value: () => unknown): void {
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

export function createSessionDraftRestore(key: string, apply: (saved: Record<string, unknown>) => void): void {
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
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
    untrack(() => apply(saved));
  });
}

export const asString = (value: unknown, fallback = ""): string => typeof value === "string" ? value : fallback;
export const asNumber = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) ? value : fallback;
export const asBoolean = (value: unknown, fallback: boolean): boolean => typeof value === "boolean" ? value : fallback;
export const asFields = (value: unknown): EmbedField[] => Array.isArray(value)
  ? value.map(field => {
    const item = (field ?? {}) as { name?: unknown; value?: unknown; inline?: unknown };
    return { name: asString(item.name), value: asString(item.value), inline: Boolean(item.inline) };
  })
  : [];
