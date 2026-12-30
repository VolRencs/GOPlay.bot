<script lang="ts">
  import type { Snippet } from "svelte";
  import { applyDocumentTheme } from "../lib/themes.ts";
  import ThemeEffects from "../components/ThemeEffects.svelte";
  import type { LayoutData } from "./$types";
  import "../styles/base.css";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  $effect.pre(() => applyDocumentTheme(data.theme));
</script>

<svelte:head>
  <meta name="description" content="Один бот и одна понятная панель: приветствия, автомодерация, роли, события, музыка и статистика." />
  <meta name="application-name" content="GOPlay" />
</svelte:head>

<ThemeEffects />
{@render children()}
