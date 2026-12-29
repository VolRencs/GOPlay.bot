<script lang="ts">
  import { untrack } from "svelte";
  import { MAX_LEVEL } from "#lib/levels.ts";

  let { level, onCommit }: { level: number; onCommit: (level: number) => boolean } = $props();

  let text = $state(untrack(() => String(level)));
  let invalid = $state(false);
  const errorId = $props.id();

  $effect.pre(() => {
    text = String(level);
    invalid = false;
  });

  const commit = () => {
    const next = Number(text);
    if (!Number.isInteger(next) || next < 1 || next > MAX_LEVEL || !onCommit(next)) {
      invalid = true;
      text = String(level);
      return;
    }
    invalid = false;
  };
</script>

<input
  type="number"
  min={1}
  max={MAX_LEVEL}
  aria-label="Уровень награды"
  aria-invalid={invalid || undefined}
  aria-describedby={invalid ? errorId : undefined}
  value={text}
  oninput={event => { text = event.currentTarget.value; }}
  onblur={commit}
  onkeydown={event => {
    if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
    else if (event.key === "Escape") { event.preventDefault(); text = String(level); invalid = false; event.currentTarget.blur(); }
  }}
/>
{#if invalid}<span id={errorId} class="hint error-note" role="alert">Уровень уже занят или вне диапазона.</span>{/if}
