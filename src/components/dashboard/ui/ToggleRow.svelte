<script lang="ts">
  let { label, checked, onChange, hideLabel = false, name, disabled = false }: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    hideLabel?: boolean;
    name?: string;
    disabled?: boolean;
  } = $props();
</script>

<label class={`${hideLabel ? "toggle-row compact" : "toggle-row"}${disabled ? " is-disabled" : ""}`}>
  {#if !hideLabel}<span class="toggle-row-text"><span>{label}</span></span>{/if}
  <span class="switch">
    <input
      type="checkbox"
      {name}
      aria-label={hideLabel ? label : undefined}
      {checked}
      {disabled}
      onchange={event => {
        const input = event.currentTarget;
        const next = input.checked;
        onChange(next);
        input.checked = checked;
      }}
    />
    <span></span>
  </span>
</label>
