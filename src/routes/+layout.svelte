<script lang="ts">
  import type { Snippet } from "svelte";
  import "../styles/tokens.css";
  import "../styles/shared.css";

  let { children }: { children: Snippet } = $props();
</script>

<svelte:head>
  <meta name="description" content="Один бот и одна понятная панель: приветствия, автомодерация, роли, события, музыка и статистика." />
  <meta name="application-name" content="GOPlay" />
</svelte:head>

{@render children()}
