"use client";

import { Suspense, lazy, useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { stripVariationSelectors } from "goemoji/discord";
import { Smile } from "lucide-react";
import type { ServerEmoji } from "../types.ts";

const EmojiPickerBody = lazy(() => import("../EmojiPickerBody.tsx"));

type PopoverCoords = { left: number; width: number; top?: number; bottom?: number };

const placeEmojiPopover = (rect: DOMRect): PopoverCoords => {
  const width = Math.min(340, window.innerWidth - 24);
  // Center the picker under the emoji trigger, not under the whole input row.
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
  const below = window.innerHeight - rect.bottom;
  const above = rect.top;
  const upwards = below < Math.min(360, window.innerHeight * 0.6) && above > below;
  return { left, width, ...(upwards ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }) };
};

export const placeSelectPopover = (rect: DOMRect): PopoverCoords => {
  const spaceBelow = window.innerHeight - rect.bottom;
  const willFlip = spaceBelow < Math.min(300, window.innerHeight / 2);
  return {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
    width: rect.width,
    ...(willFlip ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
  };
};

export function useFloatingPopover(options: {
  anchorRef: RefObject<HTMLElement | null>;
  rootRef: RefObject<HTMLElement | null>;
  popoverRef: RefObject<HTMLElement | null>;
  place: (rect: DOMRect) => PopoverCoords;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const close = useCallback(() => { setOpen(false); setCoords(null); }, []);
  const openPopover = useCallback(() => {
    const rect = options.anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    setCoords(options.place(rect));
    setOpen(true);
  }, [options.anchorRef, options.place]);
  useEffect(() => {
    if (!open) return;
    const { rootRef, popoverRef } = options;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !popoverRef.current?.contains(target)) close();
    };
    const onScrollOrResize = (event: Event) => {
      if (popoverRef.current?.contains(event.target as Node)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open, close, options.rootRef, options.popoverRef]);
  return { open, coords, close, openPopover };
}

export function EmojiPicker({ value, onChange, serverEmojis }: { value: string; onChange: (value: string) => void; serverEmojis: ServerEmoji[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const { open, coords, close, openPopover } = useFloatingPopover({ anchorRef, rootRef, popoverRef, place: placeEmojiPopover });
  const select = (emoji: string) => {
    onChange(stripVariationSelectors(emoji));
    close();
    anchorRef.current?.focus();
  };
  const dismiss = () => { close(); anchorRef.current?.focus(); };
  return (
    <div className="emoji-picker" ref={rootRef}>
      <div className="emoji-current">
        <div className="emoji-input-wrap">
          <input value={value} maxLength={96} onChange={e => onChange(e.target.value)} placeholder="Выберите эмодзи" aria-label="Эмодзи"/>
          <button type="button" ref={anchorRef} className="emoji-trigger" onClick={() => open ? close() : openPopover()} aria-expanded={open} aria-label="Выбрать эмодзи" title="Выбрать эмодзи">
            <Smile size={16}/>
          </button>
          {open && coords && createPortal(
            <div ref={popoverRef} className="emoji-popover emoji-popover-floating" style={{ left: coords.left, width: coords.width, ...(coords.top !== undefined ? { top: coords.top } : { bottom: coords.bottom }) }}>
              <Suspense fallback={<p className="emoji-note">Загружаем эмодзи…</p>}>
                <EmojiPickerBody serverEmojis={serverEmojis} onSelect={select} onEscape={dismiss}/>
              </Suspense>
            </div>, document.body)}
        </div>
      </div>
    </div>
  );
}

const modalStack: symbol[] = [];

export function ModalShell({ labelledBy, onClose, children }: { labelledBy: string; onClose?: () => void; children: ReactNode }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const close = useEffectEvent(() => onClose?.());
  useEffect(() => {
    const id = Symbol("modal");
    modalStack.push(id);
    restoreRef.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    const initial = dialog?.querySelector<HTMLElement>("[data-autofocus]")
      ?? dialog?.querySelector<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
      ?? dialog;
    initial?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== id) return;
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key !== "Tab") return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [])];
      if (!focusable.length) return;
      const first = focusable[0]!, last = focusable[focusable.length - 1]!;
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const at = modalStack.indexOf(id);
      if (at !== -1) modalStack.splice(at, 1);
      document.body.style.overflow = previousOverflow;
      restoreRef.current?.focus();
    };
  }, []);
  return <div className="modal-overlay"><div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}>{children}</div></div>;
}

type ConfirmTone = "default" | "danger";
type ConfirmItem = { message: string; confirmLabel: string; tone: ConfirmTone; resolve: (ok: boolean) => void };
let queue: ConfirmItem[] = [];
const subscribers = new Set<() => void>();
const emit = () => { for (const subscriber of subscribers) subscriber(); };
const EMPTY_QUEUE: ConfirmItem[] = [];
const subscribeConfirms = (callback: () => void) => { subscribers.add(callback); return () => { subscribers.delete(callback); }; };
const getConfirmSnapshot = () => queue;
const getConfirmServerSnapshot = () => EMPTY_QUEUE;

export function confirmAction(message: string, confirmLabel: string, tone: ConfirmTone = "default"): Promise<boolean> {
  return new Promise(resolve => {
    const item: ConfirmItem = { message, confirmLabel, tone, resolve };
    queue = [...queue, item];
    emit();
  });
}

export function ConfirmHost() {
  const items = useSyncExternalStore(subscribeConfirms, getConfirmSnapshot, getConfirmServerSnapshot);
  useEffect(() => () => {
    const pending = queue;
    queue = [];
    emit();
    for (const item of pending) item.resolve(false);
  }, []);
  const current = items[0];
  const close = (ok: boolean) => {
    if (!current) return;
    queue = queue.filter(item => item !== current);
    emit();
    current.resolve(ok);
  };
  if (!current) return null;
  return <ModalShell labelledBy="confirm-dialog-title" onClose={() => close(false)}>
    <h2 id="confirm-dialog-title">Подтвердите действие</h2>
    <p className="muted">{current.message}</p>
    <div className="modal-actions">
      <button type="button" className={current.tone === "danger" ? "btn danger" : "btn"} onClick={() => close(true)}>{current.confirmLabel}</button>
      <button type="button" data-autofocus className="btn secondary" onClick={() => close(false)}>Отмена</button>
    </div>
  </ModalShell>;
}

export const confirmDiscard = async (dirty: boolean): Promise<boolean> =>
  !dirty || confirmAction("Несохранённые изменения будут потеряны. Сбросить их?", "Сбросить", "danger");
