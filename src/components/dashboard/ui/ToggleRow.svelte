<script lang="ts">
  let { label, checked, onChange }: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
  } = $props();
</script>

<label class="toggle-row">
  <span class="toggle-row-text">
    <span>{label}</span>
  </span>
  <span class="switch">
    <input type="checkbox" {checked} onchange={event => onChange(event.currentTarget.checked)} />
    <span></span>
  </span>
</label>
