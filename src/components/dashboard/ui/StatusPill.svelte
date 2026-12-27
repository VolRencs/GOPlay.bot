<script lang="ts">
  import type { Snippet } from "svelte";

  let { tone, children }: { tone?: string; children: Snippet } = $props();
</script>

<span class={tone ? `pill ${tone}` : "pill"}>{@render children()}</span>
