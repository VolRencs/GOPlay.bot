export type PopoverCoords = { left: number; width: number; top?: number; bottom?: number };

export function listenPopoverDismiss(options: {
  isInside: (target: Node) => boolean;
  onDismiss: () => void;
}): () => void {
  const isInside = (target: EventTarget | null) => target instanceof Node && options.isInside(target);
  const onPointerDown = (event: PointerEvent) => { if (!isInside(event.target)) options.onDismiss(); };
  const onScrollOrResize = (event: Event) => { if (!isInside(event.target)) options.onDismiss(); };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.key !== "Escape") return;
    event.preventDefault();
    options.onDismiss();
  };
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
}

export const placeEmojiPopover = (rect: DOMRect): PopoverCoords => {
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
