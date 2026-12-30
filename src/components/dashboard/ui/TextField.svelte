<script lang="ts">
  let { label, value, onChange, type = "text", maxlength, placeholder }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    type?: "text" | "datetime-local" | "date";
    maxlength?: number;
    placeholder?: string;
  } = $props();
</script>

<label>
  {label}
  <input
    {type}
    {maxlength}
    {placeholder}
    value={value}
    oninput={event => onChange(event.currentTarget.value)}
  />
</label>
