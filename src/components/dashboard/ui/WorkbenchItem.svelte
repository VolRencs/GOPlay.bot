<script lang="ts">
  import type { Snippet } from "svelte";

  let { active, onClick, title, meta, actions }: {
    active: boolean;
    onClick: () => void;
    title: Snippet;
    meta?: Snippet;
    actions?: Snippet;
  } = $props();
</script>

<div class={`workbench-item${active ? " active" : ""}`}>
  <button type="button" class="workbench-item-main" aria-pressed={active} onclick={onClick}>
    <strong>{@render title()}</strong>
    {#if meta != null}<small>{@render meta()}</small>{/if}
  </button>
  {#if actions}{@render actions()}{/if}
</div>
