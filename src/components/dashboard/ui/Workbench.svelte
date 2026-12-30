<script lang="ts">
  import type { Snippet } from "svelte";

  let { listLabel, listAction, list, children }: { listLabel?: string; listAction?: Snippet; list: Snippet; children: Snippet } = $props();
</script>

<div class="workbench">
  <aside class="card workbench-list">
    {#if listLabel}
      <div class="workbench-side-head">
        <span class="field-label">{listLabel}</span>
        {#if listAction}{@render listAction()}{/if}
      </div>
    {/if}
    {@render list()}
  </aside>
  {@render children()}
</div>
