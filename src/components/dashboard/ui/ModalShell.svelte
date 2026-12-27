<script lang="ts">
  import type { Snippet } from "svelte";

  let { labelledBy, onClose, children }: { labelledBy: string; onClose?: () => void; children: Snippet } = $props();

  let dialogEl: HTMLDialogElement;

  $effect(() => {
    const dialog = dialogEl;
    dialog.showModal();
    const initial = dialog.querySelector<HTMLElement>("[data-autofocus]")
      ?? dialog.querySelector<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
      ?? dialog;
    initial.focus();
    return () => { if (dialog.open) dialog.close(); };
  });
</script>

<dialog
  bind:this={dialogEl}
  class="modal"
  aria-labelledby={labelledBy}
  oncancel={event => { event.preventDefault(); onClose?.(); }}
>
  {@render children()}
</dialog>
