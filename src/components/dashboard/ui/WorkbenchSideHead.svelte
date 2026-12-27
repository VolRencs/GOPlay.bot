<script lang="ts">
  import type { Snippet } from "svelte";

  let { label, action }: { label: string; action?: Snippet } = $props();
</script>

<div class="workbench-side-head">
  <span class="field-label">{label}</span>
  {#if action}{@render action()}{/if}
</div>
