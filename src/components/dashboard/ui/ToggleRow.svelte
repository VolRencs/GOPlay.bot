<script lang="ts">
  let { label, checked, onChange, hideLabel = false, name }: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    hideLabel?: boolean;
    name?: string;
  } = $props();
</script>

<label class={hideLabel ? "toggle-row compact" : "toggle-row"}>
  {#if !hideLabel}<span class="toggle-row-text"><span>{label}</span></span>{/if}
  <span class="switch">
    <input type="checkbox" {name} aria-label={hideLabel ? label : undefined} {checked} onchange={event => onChange(event.currentTarget.checked)} />
    <span></span>
  </span>
</label>
