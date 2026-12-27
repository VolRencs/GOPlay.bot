<script lang="ts">
  import ModalShell from "./ModalShell.svelte";
  import { clearConfirms, closeConfirm, confirmState } from "./confirm.svelte.ts";

  const current = $derived(confirmState.queue[0]);

  $effect(() => () => clearConfirms());
</script>

{#if current}
  {#key current}
    <ModalShell labelledBy="confirm-dialog-title" onClose={() => closeConfirm(current, false)}>
      <h2 id="confirm-dialog-title">Подтвердите действие</h2>
      <p class="muted">{current.message}</p>
      <div class="modal-actions">
        <button type="button" class={current.tone === "danger" ? "btn danger" : "btn"} onclick={() => closeConfirm(current, true)}>{current.confirmLabel}</button>
        <button type="button" data-autofocus class="btn secondary" onclick={() => closeConfirm(current, false)}>Отмена</button>
      </div>
    </ModalShell>
  {/key}
{/if}
