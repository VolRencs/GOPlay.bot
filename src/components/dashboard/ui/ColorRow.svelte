<script lang="ts">
  import { COLOR_PRESETS } from "#lib/colors.ts";

  let { color, onChange, label = "Цвет", presets = true }: {
    color: string;
    onChange: (color: string) => void;
    label?: string;
    presets?: boolean;
  } = $props();
</script>

<div class="color-field">
  <span>{label}</span>
  {#if presets}
    <div class="color-presets">
      {#each COLOR_PRESETS as preset (preset)}
        <button
          type="button"
          class={`color-preset ${color === preset ? "active" : ""}`}
          style={`background: ${preset}`}
          onclick={() => onChange(preset)}
          aria-label={`Цвет ${preset}`}
          aria-pressed={color === preset}
        ></button>
      {/each}
    </div>
  {/if}
  <span class="color-swatch" style={`background: ${color}`} title={color}>
    <input type="color" value={color} oninput={e => onChange(e.currentTarget.value)} aria-label={label} />
  </span>
  <code>{color}</code>
</div>
