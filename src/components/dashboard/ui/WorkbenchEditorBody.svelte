<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<div class="workbench-editor-body is-simple">
  <div class="rule-config">{@render children()}</div>
</div>
