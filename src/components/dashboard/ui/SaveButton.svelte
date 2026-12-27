<script lang="ts">
  let { saving, onClick, label = "Сохранить", disabled, savingLabel = "Сохраняем…" }: {
    saving: boolean;
    onClick: () => void;
    label?: string;
    disabled: boolean;
    savingLabel?: string;
  } = $props();
</script>

<button type="button" class="btn success" disabled={disabled || saving} aria-busy={saving} onclick={onClick}>
  {saving ? savingLabel : label}
</button>
