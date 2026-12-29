<script lang="ts">
  import type { Snippet } from "svelte";
  import { themeColor } from "../lib/themes.ts";
  import ThemeEffects from "../components/ThemeEffects.svelte";
  import type { LayoutData } from "./$types";
  import "../styles/tokens.css";
  import "../styles/themes.css";
  import "../styles/shared.css";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  $effect.pre(() => {
    const theme = data.theme;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColor(theme));
  });
</script>

<svelte:head>
  <meta name="description" content="Один бот и одна понятная панель: приветствия, автомодерация, роли, события, музыка и статистика." />
  <meta name="application-name" content="GOPlay" />
</svelte:head>

<ThemeEffects />
{@render children()}
