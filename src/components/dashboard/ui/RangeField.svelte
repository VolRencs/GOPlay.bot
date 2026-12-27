<script lang="ts">
  import type { Snippet } from "svelte";

  let { label, value, min, max, onChange, formatValue, hint, minLabel, maxLabel, className }: {
    label: string | Snippet;
    value: number;
    min: number;
    max: number;
    onChange: (value: number) => void;
    formatValue?: (value: number) => string;
    hint?: string;
    minLabel?: string;
    maxLabel?: string;
    className?: string;
  } = $props();

  const percent = $derived(max > min ? ((value - min) / (max - min)) * 100 : 0);
  const ariaLabel = $derived(typeof label === "string" ? label : undefined);
</script>

<label class={className ? `range-field ${className}` : "range-field"}>
  <div class="range-head">
    <span class="field-label">{#if typeof label === "string"}{label}{:else}{@render label()}{/if}</span>
    <output class="range-value">{formatValue ? formatValue(value) : String(value)}</output>
  </div>
  <input
    type="range"
    {min}
    {max}
    {value}
    aria-label={ariaLabel}
    style={`--range-fill: ${Math.min(100, Math.max(0, percent))}%`}
    oninput={event => onChange(Number(event.currentTarget.value))}
  />
  {#if minLabel !== undefined || maxLabel !== undefined}
    <div class="range-scale"><span>{minLabel ?? min}</span><span>{maxLabel ?? max}</span></div>
  {/if}
  {#if hint}<span class="hint">{hint}</span>{/if}
</label>
