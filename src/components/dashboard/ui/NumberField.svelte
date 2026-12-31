<script lang="ts">
  import { untrack } from "svelte";

  let { label, hint, value, min, max, onChange, validate, live = false, invalidMessage = "Некорректное значение." }: {
    label: string;
    hint?: string;
    value: number;
    min: number;
    max?: number;
    onChange?: (value: number) => void;
    validate?: (value: number) => boolean;
    live?: boolean;
    invalidMessage?: string;
  } = $props();

  let text = $state(untrack(() => String(value)));
  let cancel = false;
  let invalid = $state(false);
  const errorId = $props.id();

  $effect.pre(() => {
    text = String(value);
    invalid = false;
  });

  const commit = () => {
    if (cancel) { cancel = false; text = String(value); return; }
    if (!text.trim()) { text = String(value); return; }
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) { text = String(value); return; }
    const rounded = Math.round(parsed);
    if (validate) {
      const outOfRange = rounded < min || (max !== undefined && rounded > max);
      if (!Number.isInteger(Number(text)) || outOfRange || !validate(rounded)) {
        invalid = true;
        text = String(value);
        return;
      }
      invalid = false;
      text = String(rounded);
      if (rounded !== value) onChange?.(rounded);
      return;
    }
    const next = Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min, rounded));
    invalid = false;
    text = String(next);
    if (next !== value) onChange?.(next);
  };

  const onInput = (raw: string) => {
    text = raw;
    invalid = false;
    if (!live || !raw.trim()) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return;
    const rounded = Math.round(parsed);
    if (rounded < min || (max !== undefined && rounded > max)) return;
    if (validate && !validate(rounded)) return;
    if (rounded !== value) onChange?.(rounded);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      (event.currentTarget as HTMLInputElement).blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancel = true;
      invalid = false;
      (event.currentTarget as HTMLInputElement).blur();
    }
  };
</script>

<label>
  {label}
  {#if hint}<span class="muted"> {hint}</span>{/if}
  <input
    type="number"
    step={1}
    {min}
    {max}
    value={text}
    aria-invalid={invalid || undefined}
    aria-describedby={invalid ? errorId : undefined}
    oninput={event => onInput(event.currentTarget.value)}
    onblur={commit}
    onkeydown={onKeyDown}
  />
</label>
{#if invalid}<span id={errorId} class="hint error-note" role="alert">{invalidMessage}</span>{/if}
