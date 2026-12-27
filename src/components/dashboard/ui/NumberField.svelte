<script lang="ts">
  import { untrack, type Snippet } from "svelte";

  let { label, hint, value, min, max, onChange }: {
    label: string | Snippet;
    hint?: string;
    value: number;
    min: number;
    max?: number;
    onChange: (value: number) => void;
  } = $props();

  let text = $state(untrack(() => String(value)));
  let cancel = false;

  $effect(() => {
    text = String(value);
  });

  const commit = () => {
    if (cancel) { cancel = false; text = String(value); return; }
    if (!text.trim()) { text = String(value); return; }
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) { text = String(value); return; }
    const next = Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min, Math.round(parsed)));
    text = String(next);
    if (next !== value) onChange(next);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      (event.currentTarget as HTMLInputElement).blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancel = true;
      text = String(value);
      (event.currentTarget as HTMLInputElement).blur();
    }
  };
</script>

<label>
  {#if typeof label === "string"}{label}{:else}{@render label()}{/if}
  {#if hint}<span class="muted"> {hint}</span>{/if}
  <input
    type="number"
    step={1}
    {min}
    {max}
    value={text}
    oninput={event => { text = event.currentTarget.value; }}
    onblur={commit}
    onkeydown={onKeyDown}
  />
</label>
