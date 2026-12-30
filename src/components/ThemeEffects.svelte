<script lang="ts">
  import { mountThemeEffects } from "../lib/theme-effects.ts";
  import { DEFAULT_THEME, isThemeId, type ThemeId } from "../lib/themes.ts";

  let back: HTMLCanvasElement | undefined = $state();
  let front: HTMLCanvasElement | undefined = $state();

  function readDocumentTheme(): ThemeId {
    const value = document.documentElement.dataset.theme ?? "";
    return isThemeId(value) ? value : DEFAULT_THEME;
  }

  $effect(() => {
    const backCanvas = back;
    const frontCanvas = front;
    if (!backCanvas || !frontCanvas) return;

    let activeTheme = readDocumentTheme();
    let stopEffects = mountThemeEffects(activeTheme, backCanvas, frontCanvas);

    const observer = new MutationObserver(() => {
      const nextTheme = readDocumentTheme();
      if (nextTheme === activeTheme) return;
      stopEffects();
      activeTheme = nextTheme;
      stopEffects = mountThemeEffects(activeTheme, backCanvas, frontCanvas);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      observer.disconnect();
      stopEffects();
    };
  });
</script>

<aside class="theme-fx theme-fx--back" aria-hidden="true">
  <span class="fx fx-fog fx-fog--a"></span>
  <span class="fx fx-fog fx-fog--b"></span>
  <canvas class="fx-canvas" bind:this={back}></canvas>
</aside>
<aside class="theme-fx theme-fx--front" aria-hidden="true">
  <canvas class="fx-canvas" bind:this={front}></canvas>
</aside>
