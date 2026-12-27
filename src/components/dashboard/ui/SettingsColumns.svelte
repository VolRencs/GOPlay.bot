<script lang="ts">
  import type { Snippet } from "svelte";

  let { left, right }: { left: Snippet; right: Snippet } = $props();
</script>

<div class="settings-columns">
  <div class="settings-column">{@render left()}</div>
  <div class="settings-column">{@render right()}</div>
</div>
