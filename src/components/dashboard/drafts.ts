"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { safeJson } from "../../lib/json.ts";
import type { EmbedField } from "./types.ts";

export const clearSessionDraft = (key: string): void => {
  try { sessionStorage.removeItem(key); } catch {  }
};

const writeSessionDraft = (key: string, value: unknown) => {
  try { sessionStorage.setItem(key, JSON.stringify(value, (_key, item) => item instanceof File ? undefined : item)); } catch {  }
};

export function useSessionDraft(key: string, enabled: boolean, deps: readonly unknown[], value: () => unknown): void {
  const write = useEffectEvent(() => { if (enabled) writeSessionDraft(key, value()); });
  const wasDirty = useRef(false);
  useEffect(() => {
    if (!enabled) {
      if (wasDirty.current) {
        wasDirty.current = false;
        clearSessionDraft(key);
      }
      return;
    }
    wasDirty.current = true;
    const timer = setTimeout(write, 400);
    return () => clearTimeout(timer);
  }, [key, enabled, ...deps]);
  useEffect(() => () => write(), []);
}

export function useSessionDraftRestore(key: string, apply: (saved: Record<string, unknown>) => void): void {
  const applyEvent = useEffectEvent(apply);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return;
      const saved = safeJson<Record<string, unknown>>(raw, {});
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
      applyEvent(saved);
    } catch {  }
  }, [key]);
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
