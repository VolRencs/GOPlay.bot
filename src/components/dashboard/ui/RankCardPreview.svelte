<script module lang="ts">
  import type { RankCardDesign as RankDesign } from "#lib/rank/designs.ts";
  import { paintRankArt } from "#lib/rank/art.ts";

  const previewImages = new Map<string, ImageData>();

  function previewImage(design: RankDesign): ImageData {
    const cached = previewImages.get(design.id);
    if (cached) return cached;
    const surface = paintRankArt(design, 0.5, 2);
    const image = new ImageData(surface.toRgba(), surface.pixelWidth, surface.pixelHeight);
    previewImages.set(design.id, image);
    return image;
  }
</script>

<script lang="ts">
  import { isLightRankCard, type RankCardDesign } from "#lib/rank/designs.ts";

  let { design, locked = false, selected = false }: {
    design: RankCardDesign;
    locked?: boolean;
    selected?: boolean;
  } = $props();

  let canvas = $state<HTMLCanvasElement>();

  $effect(() => {
    const target = canvas;
    if (!target) return;
    const image = previewImage(design);
    target.width = image.width;
    target.height = image.height;
    const context = target.getContext("2d");
    if (!context) return;
    context.putImageData(image, 0, 0);
  });

  const p = $derived(design.palette);
  const style = $derived([
    `--rc-top:${p.bgTop}`,
    `--rc-bottom:${p.bgBottom}`,
    `--rc-accent:${p.accent}`,
    `--rc-accent2:${p.accent2}`,
    `--rc-text:${p.text}`,
    `--rc-muted:${p.muted}`,
    `--rc-panel:${p.panel}`,
    `--rc-track:${p.track}`,
    `--rc-border:${p.accent}`,
  ].join(";"));
</script>

<div
  class={["rank-preview", { "is-light": isLightRankCard(design), "is-locked": locked, "is-selected": selected, "is-legend": design.kind === "legend" }]}
  data-pattern={design.pattern}
  style={style}
  role="img"
  aria-label={`Стиль карточки ${design.title.ru}`}
>
  <canvas class="rank-preview-art" bind:this={canvas} aria-hidden="true"></canvas>

  <div class="rank-preview-shade"></div>
  <div class="rank-preview-content">
    <span class="rank-preview-avatar"></span>
    <div class="rank-preview-info">
      <strong>Вы</strong>
      <span>Ур. 12 · #4</span>
      <i><b></b></i>
    </div>
  </div>
  <span class="rank-preview-title">{design.title.ru}</span>
  {#if locked}<span class="rank-preview-badge rank-preview-lock" aria-hidden="true">🔒</span>{/if}
  {#if selected}<span class="rank-preview-badge rank-preview-check" aria-hidden="true">✓</span>{/if}
</div>

<style>
  .rank-preview {
    position: relative;
    width: 100%;
    aspect-ratio: 1000 / 340;
    overflow: hidden;
    color: var(--rc-text);
    background: linear-gradient(135deg, var(--rc-top), var(--rc-bottom));
    border: 1px solid color-mix(in srgb, var(--rc-border) 65%, transparent);
    border-radius: var(--r-2);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 5%);
    isolation: isolate;
    transition: border-color .18s var(--t), box-shadow .18s var(--t), transform .18s var(--t);
  }
  .rank-preview.is-legend {
    border-color: color-mix(in srgb, var(--rc-accent) 80%, white 10%);
    box-shadow: 0 0 0 1px rgb(255 255 255 / 16%), 0 0 24px rgb(56 189 248 / 22%);
  }
  .rank-preview.is-selected {
    border-color: var(--pink);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--pink) 65%, transparent), 0 0 24px rgb(233 53 255 / 26%);
  }
  .rank-preview-art {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
  }
  .rank-preview-shade {
    position: absolute;
    inset: 0;
    z-index: 1;
    background:
      linear-gradient(90deg, rgb(0 0 0 / 12%) 0%, transparent 48%),
      linear-gradient(0deg, rgb(0 0 0 / 16%) 0%, transparent 42%);
    pointer-events: none;
  }
  .rank-preview.is-light .rank-preview-shade {
    background:
      linear-gradient(90deg, rgb(255 255 255 / 26%) 0%, transparent 48%),
      linear-gradient(0deg, rgb(255 255 255 / 18%) 0%, transparent 42%);
  }
  .rank-preview.is-light .rank-preview-info {
    text-shadow: 0 1px 2px rgb(255 255 255 / 45%);
  }
  .rank-preview-content {
    position: absolute;
    z-index: 2;
    inset: 13% 5% 21% 5%;
    display: grid;
    grid-template-columns: 16% minmax(0, 1fr);
    gap: 5%;
    align-items: center;
  }
  .rank-preview-avatar {
    box-sizing: border-box;
    width: 100%;
    aspect-ratio: 1;
    border: 2px solid var(--rc-accent);
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, var(--rc-text), var(--rc-accent2) 40%, var(--rc-panel) 78%);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--rc-accent) 28%, transparent);
  }
  .rank-preview-info {
    display: grid;
    gap: .12rem;
    justify-items: center;
    min-width: 0;
    text-align: center;
    text-shadow: 0 1px 2px rgb(0 0 0 / 28%);
  }
  .rank-preview-info strong {
    overflow: hidden;
    font-size: clamp(.58rem, 1.25vw, .76rem);
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rank-preview-info > span {
    color: var(--rc-muted);
    font-size: clamp(.46rem, .9vw, .58rem);
    line-height: 1.15;
    white-space: nowrap;
  }
  .rank-preview-info > i {
    display: block;
    width: 100%;
    height: 4px;
    margin-top: 2px;
    overflow: hidden;
    background: var(--rc-track);
    border-radius: 999px;
  }
  .rank-preview-info > i > b {
    display: block;
    width: 62%;
    height: 100%;
    background: linear-gradient(90deg, var(--rc-accent), var(--rc-accent2));
    border-radius: inherit;
  }
  .rank-preview-title {
    position: absolute;
    right: 5%;
    bottom: 7%;
    z-index: 3;
    max-width: 55%;
    overflow: hidden;
    padding: .12rem .42rem;
    color: var(--rc-text);
    font-size: clamp(.46rem, .9vw, .58rem);
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
    background: color-mix(in srgb, var(--rc-panel) 78%, transparent);
    border: 1px solid color-mix(in srgb, var(--rc-accent) 45%, transparent);
    border-radius: 999px;
  }
  .rank-preview-badge {
    position: absolute;
    top: 4%;
    right: 4%;
    z-index: 4;
    display: grid;
    width: 20px;
    height: 20px;
    place-items: center;
    font-size: .65rem;
    line-height: 1;
    border-radius: 50%;
    backdrop-filter: blur(6px);
  }
  .rank-preview-lock {
    background: rgb(0 0 0 / 45%);
    border: 1px solid rgb(255 255 255 / 18%);
  }
  .rank-preview-check {
    color: #fff;
    background: var(--pink);
    box-shadow: 0 0 14px rgb(233 53 255 / 55%);
  }
  .rank-preview.is-locked {
    filter: saturate(.55) brightness(.82);
  }
  .rank-preview.is-locked .rank-preview-content,
  .rank-preview.is-locked .rank-preview-title {
    opacity: .72;
  }
  .rank-preview.is-selected {
    transform: translateY(-1px);
  }
</style>
