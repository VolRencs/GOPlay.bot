<script lang="ts">
  import type { Snippet } from "svelte";
  import "../../styles/dashboard.css";
  import "../../styles/pages.css";

  let { children }: { children: Snippet } = $props();
</script>

<svelte:head>
  <title>Панель управления · GOPlay</title>
</svelte:head>

{@render children()}
