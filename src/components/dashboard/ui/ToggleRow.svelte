<script lang="ts">
  import type { Snippet } from "svelte";

  let { label, checked, onChange, disabled = false }: {
    label: string | Snippet;
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
  } = $props();
</script>

<label class="toggle-row">
  <span class="toggle-row-text">
    <span>{#if typeof label === "string"}{label}{:else}{@render label()}{/if}</span>
  </span>
  <span class="switch">
    <input type="checkbox" {checked} {disabled} onchange={event => onChange(event.currentTarget.checked)} />
    <span></span>
  </span>
</label>
