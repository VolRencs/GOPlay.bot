<script lang="ts">
  import type { Snippet } from "svelte";

  let { list, children }: { list: Snippet; children: Snippet } = $props();
</script>

<div class="workbench">
  <aside class="card workbench-list">{@render list()}</aside>
  {@render children()}
</div>
