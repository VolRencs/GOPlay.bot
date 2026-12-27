<script lang="ts">
  import type { Snippet } from "svelte";
  import { modalStack } from "./modalStack.ts";

  let { labelledBy, onClose, children }: { labelledBy: string; onClose?: () => void; children: Snippet } = $props();

  let dialogEl: HTMLDivElement;
  let restoreEl: HTMLElement | null = null;

  $effect(() => {
    const id = Symbol("modal");
    modalStack.push(id);
    restoreEl = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogEl;
    const initial = dialog?.querySelector<HTMLElement>("[data-autofocus]")
      ?? dialog?.querySelector<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
      ?? dialog;
    initial?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== id) return;
      if (event.key === "Escape") { event.preventDefault(); onClose?.(); return; }
      if (event.key !== "Tab") return;
      const focusable = [...(dialogEl?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [])];
      if (!focusable.length) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const at = modalStack.indexOf(id);
      if (at !== -1) modalStack.splice(at, 1);
      document.body.style.overflow = previousOverflow;
      restoreEl?.focus();
    };
  });
</script>

<div class="modal-overlay">
  <div bind:this={dialogEl} class="modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabindex="-1">
    {@render children()}
  </div>
</div>
