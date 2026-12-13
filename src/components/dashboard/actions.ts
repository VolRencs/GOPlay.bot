"use client";

import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";

export function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) { setUrl(""); return; }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const run = async (action: () => unknown) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try { return await action(); } finally { busyRef.current = false; setBusy(false); }
  };
  return { busy, run };
}

export function useDismissOnOutside<T extends HTMLElement>(ref: RefObject<T | null>, open: boolean, onClose: () => void): void {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: Event) => { if (!ref.current?.contains(event.target as Node)) close(); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [ref, open]);
}
