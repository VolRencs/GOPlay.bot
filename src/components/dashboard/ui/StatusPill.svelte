<script lang="ts">
  import type { Snippet } from "svelte";

  let { tone, label, children }: { tone?: string; label?: string; children: Snippet } = $props();
</script>

<span class={tone ? `pill ${tone}` : "pill"} aria-label={label}>{@render children()}</span>
