<script lang="ts">
  import type { RankCardDesign } from "#lib/rank/designs.ts";

  let { design, locked = false, selected = false }: {
    design: RankCardDesign;
    locked?: boolean;
    selected?: boolean;
  } = $props();

  const uid = $props.id();
  const p = $derived(design.palette);
  const spectrum = $derived(design.spectrum ?? [design.palette.accent, design.palette.accent2]);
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
  const equalizer = [23, 44, 31, 57, 38, 49, 27, 53, 36, 61, 32, 46, 25, 50, 34, 42] as const;
  const confetti = Array.from({ length: 42 }, (_, index) => {
    let state = (4241 + index * 197) >>> 0;
    state = (state * 1664525 + 1013904223) >>> 0;
    const x = 178 + (state % 138);
    state = (state * 1664525 + 1013904223) >>> 0;
    const y = 14 + (state % 88);
    return { x, y, size: 2 + (index % 3), color: index % 3, diamond: index % 4 === 0 };
  });
  const sparkles = [
    [238, 16, 5, 1], [304, 22, 6, 4], [264, 86, 4, 2], [310, 80, 5, 0], [218, 92, 3, 3], [250, 52, 3, 4], [298, 52, 4, 2],
  ] as const;
</script>

<div
  class={["rank-preview", { "is-light": design.id === "light", "is-locked": locked, "is-selected": selected, "is-legend": design.kind === "legend" }]}
  data-pattern={design.pattern}
  style={style}
  role="img"
  aria-label={`Стиль карточки ${design.title.ru}`}
>
  <svg class="rank-preview-art" viewBox="0 0 320 110" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    {#if design.pattern === "minimal"}
      {#if design.id === "light"}
        <polygon points="170,0 235,0 320,78 255,110" fill={p.accent} opacity=".12" />
        <polygon points="225,0 260,0 320,48 285,110" fill={p.accent2} opacity=".1" />
        <circle cx="276" cy="12" r="46" fill={p.accent} opacity=".12" />
        <circle cx="280" cy="86" r="34" fill="none" stroke={p.accent2} stroke-width="1" opacity=".22" />
        <circle cx="24" cy="102" r="40" fill={p.accent2} opacity=".1" />
      {:else}
        <defs>
          <pattern id={`${uid}-grid`} width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M24 0H0V24" fill="none" stroke={p.accent} stroke-width=".6" opacity=".14" />
          </pattern>
        </defs>
        <rect width="320" height="110" fill={`url(#${uid}-grid)`} />
        <circle cx="286" cy="10" r="54" fill={p.accent} opacity=".17" />
        <circle cx="18" cy="104" r="46" fill={p.accent2} opacity=".12" />
        <circle cx="284" cy="28" r="34" fill="none" stroke={p.accent2} stroke-width="1" opacity=".18" />
      {/if}
    {:else if design.pattern === "waves"}
      <path d="M0 78C48 70 82 86 128 78S216 70 320 82" fill="none" stroke={p.accent2} stroke-width="2" opacity=".2" />
      <path d="M0 92C56 84 94 100 148 92S232 84 320 96" fill="none" stroke={p.accent} stroke-width="2" opacity=".16" />
      <g opacity=".42">
        <rect x="214" y="12" width="76" height="23" rx="7" fill={p.accent} />
        <polygon points="221,34 221,40 229,34" fill={p.accent} />
        <rect x="224" y="20" width="34" height="2" rx="1" fill={p.text} opacity=".7" />
        <rect x="224" y="26" width="22" height="2" rx="1" fill={p.text} opacity=".45" />
        <rect x="238" y="42" width="68" height="21" rx="7" fill={p.accent2} />
        <polygon points="294,62 294,68 286,62" fill={p.accent2} />
        <rect x="248" y="49" width="28" height="2" rx="1" fill={p.text} opacity=".7" />
        <rect x="248" y="55" width="18" height="2" rx="1" fill={p.text} opacity=".45" />
        <rect x="210" y="70" width="54" height="18" rx="6" fill={p.accent} />
        <polygon points="217,87 217,92 224,87" fill={p.accent} />
      </g>
      <circle cx="200" cy="40" r="2" fill={p.accent2} opacity=".7" />
      <circle cx="192" cy="46" r="2" fill={p.accent2} opacity=".5" />
      <circle cx="184" cy="52" r="2" fill={p.accent2} opacity=".35" />
    {:else if design.pattern === "bars"}
      <circle cx="48" cy="48" r="34" fill="none" stroke={p.accent} stroke-width="1" opacity=".24" />
      <circle cx="48" cy="48" r="42" fill="none" stroke={p.accent2} stroke-width="1" opacity=".14" />
      {#each equalizer as height, index}
        <rect x={206 + index * 6.8} y={76 - height} width="4" height={height} rx="2" fill={index % 2 ? p.accent2 : p.accent} opacity=".48" />
      {/each}
      <line x1="202" y1="18" x2="202" y2="76" stroke={p.accent} stroke-width="1" opacity=".3" />
    {:else if design.pattern === "crown"}
      {#each Array.from({ length: 8 }) as _, index}
        <line x1="282" y1="16" x2={282 + Math.cos(-0.4 + index * 0.28) * 90} y2={16 + Math.sin(-0.4 + index * 0.28) * 90} stroke={index % 2 ? p.accent2 : p.accent} stroke-width="1" opacity=".1" />
      {/each}
      <circle cx="278" cy="34" r="34" fill={p.accent} opacity=".13" />
      <circle cx="278" cy="34" r="34" fill="none" stroke={p.accent2} stroke-width="1" opacity=".35" />
      <polygon points="248,48 246,27 261,38 278,19 295,38 310,27 308,48" fill={p.accent} opacity=".65" />
      <rect x="246" y="45" width="64" height="9" rx="3" fill={p.accent} opacity=".7" />
      <circle cx="278" cy="18" r="3" fill={p.accent2} />
      <circle cx="246" cy="26" r="2.5" fill={p.accent2} />
      <circle cx="310" cy="26" r="2.5" fill={p.accent2} />
      <line x1="310" y1="10" x2="310" y2="100" stroke={p.accent2} stroke-width="1" opacity=".3" />
      <line x1="315" y1="10" x2="315" y2="100" stroke={p.accent2} stroke-width="1" opacity=".2" />
    {:else if design.pattern === "confetti"}
      {#each Array.from({ length: 6 }) as _, index}
        <line x1="314" y1="4" x2={180 + index * 28} y2="110" stroke={index % 2 ? p.accent : p.accent2} stroke-width="1" opacity=".1" />
      {/each}
      <path d="M180 14Q250 34 318 12" fill="none" stroke={p.accent} stroke-width="1.5" opacity=".55" />
      {#each Array.from({ length: 7 }) as _, index}
        <polygon
          points={`${192 + index * 19},${23 + index * 1.4} ${211 + index * 19},${24 + index * 1.4} ${201 + index * 19},${36 + index * 1.4}`}
          fill={index % 2 ? p.accent2 : p.accent}
          opacity=".45"
        />
      {/each}
      {#each confetti as piece}
        {#if piece.diamond}
          <polygon points={`${piece.x},${piece.y - piece.size} ${piece.x + piece.size},${piece.y} ${piece.x},${piece.y + piece.size} ${piece.x - piece.size},${piece.y}`} fill={piece.color === 0 ? p.text : piece.color === 1 ? p.accent : p.accent2} opacity=".55" />
        {:else}
          <rect x={piece.x} y={piece.y} width={piece.size * 1.5} height={piece.size} rx=".8" fill={piece.color === 0 ? p.text : piece.color === 1 ? p.accent : p.accent2} opacity=".5" />
        {/if}
      {/each}
      <circle cx="294" cy="22" r="28" fill={p.accent} opacity=".13" />
    {:else if design.pattern === "seal"}
      <line x1="12" y1="0" x2="12" y2="110" stroke={p.accent} stroke-width="1.5" opacity=".2" />
      <line x1="17" y1="0" x2="17" y2="110" stroke={p.accent} stroke-width="1" opacity=".14" />
      <circle cx="278" cy="34" r="27" fill={p.accent} opacity=".2" />
      <circle cx="278" cy="34" r="23" fill="none" stroke={p.accent} stroke-width="2" opacity=".65" />
      <circle cx="278" cy="34" r="19" fill="none" stroke={p.accent2} stroke-width="1" opacity=".65" />
      {#each Array.from({ length: 16 }) as _, index}
        <circle cx={278 + Math.cos(index / 16 * Math.PI * 2) * 29} cy={34 + Math.sin(index / 16 * Math.PI * 2) * 29} r="1.5" fill={p.accent2} opacity=".55" />
      {/each}
      <line x1="278" y1="22" x2="278" y2="48" stroke={p.accent2} stroke-width="1.5" opacity=".8" />
      <line x1="267" y1="27" x2="289" y2="27" stroke={p.accent2} stroke-width="1.5" opacity=".8" />
      <circle cx="267" cy="34" r="4" fill={p.accent2} opacity=".35" />
      <circle cx="289" cy="34" r="4" fill={p.accent2} opacity=".35" />
      <rect x="270" y="49" width="16" height="2" rx="1" fill={p.accent2} opacity=".6" />
      <line x1="258" y1="82" x2="302" y2="82" stroke={p.accent2} stroke-width="1" opacity=".25" />
    {:else if design.pattern === "vinyl"}
      {#each Array.from({ length: 8 }) as _, index}
        <line x1={196 + index * 17} y1="74" x2={196 + index * 17} y2="110" stroke={p.accent2} stroke-width="1" opacity=".16" />
      {/each}
      {#each Array.from({ length: 4 }) as _, index}
        <line x1="196" y1={78 + index * 9} x2="320" y2={78 + index * 9} stroke={p.accent} stroke-width="1" opacity=".14" />
      {/each}
      <circle cx="278" cy="33" r="33" fill={p.accent} opacity=".13" />
      <circle cx="278" cy="33" r="27" fill={p.panel} opacity=".9" />
      {#each [25, 21, 17, 13] as radius, index}
        <circle cx="278" cy="33" r={radius} fill="none" stroke={index % 2 ? p.accent2 : p.accent} stroke-width="1" opacity=".45" />
      {/each}
      <circle cx="278" cy="33" r="8" fill={p.accent2} opacity=".8" />
      <circle cx="278" cy="33" r="2" fill={p.panel} />
      {#each [12, 20, 16, 26, 18] as height, index}
        <rect x={204 + index * 5} y={52 - height} width="3" height={height} rx="1.5" fill={index % 2 ? p.accent2 : p.accent} opacity=".42" />
      {/each}
    {:else}
      {#each Array.from({ length: 9 }) as _, index}
        <polygon
          points={`${index * 41 - 45},0 ${index * 41 + 3},0 ${index * 41 + 41},110 ${index * 41 - 7},110`}
          fill={spectrum[index % spectrum.length]}
          opacity=".16"
        />
      {/each}
      <circle cx="278" cy="32" r="38" fill={spectrum[0]} opacity=".13" />
      <polygon points="276,2 314,28 282,64 244,30" fill={spectrum[0]} opacity=".32" />
      <polygon points="276,2 281,32 244,30" fill={spectrum[1]} opacity=".36" />
      <polygon points="314,28 281,32 282,64" fill={spectrum[2]} opacity=".32" />
      <polygon points="276,2 314,28 281,32" fill={spectrum[4]} opacity=".3" />
      <polygon points="281,32 282,64 244,30" fill={spectrum[3]} opacity=".26" />
      {#each sparkles as [x, y, radius, colorIndex]}
        <polygon
          points={`${x},${y - radius} ${x + radius * .25},${y - radius * .25} ${x + radius},${y} ${x + radius * .25},${y + radius * .25} ${x},${y + radius} ${x - radius * .25},${y + radius * .25} ${x - radius},${y} ${x - radius * .25},${y - radius * .25}`}
          fill={spectrum[colorIndex % spectrum.length]}
          opacity=".85"
        />
      {/each}
    {/if}
  </svg>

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
