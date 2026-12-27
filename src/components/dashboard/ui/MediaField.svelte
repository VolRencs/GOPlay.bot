<script lang="ts">
  import type { Snippet } from "svelte";

  let { icon, label, file, previewUrl, saved, onPick, onClear, clearLabel = "Удалить" }: {
    icon?: Snippet;
    label: string;
    file: File | null;
    previewUrl: string;
    saved: boolean;
    onPick: (file: File | null) => void;
    onClear: () => void;
    clearLabel?: string;
  } = $props();

  let inputEl: HTMLInputElement;

  $effect(() => {
    if (!file && inputEl) inputEl.value = "";
  });
</script>

<div class="media-upload-wrap">
  <label class="media-upload">
    {#if icon}{@render icon()}{/if}
    <span>{label}</span>
    <input
      bind:this={inputEl}
      type="file"
      accept="image/png,image/jpeg,image/webp,image/gif"
      onchange={e => onPick(e.currentTarget.files?.[0] ?? null)}
    />
    <em>{file?.name ?? (saved ? "Сохранено — заменить" : "PNG, JPG, GIF")}</em>
    {#if previewUrl}<img class="media-preview" src={previewUrl} alt="" />{/if}
  </label>
  {#if saved || file}
    <button type="button" class="btn danger small media-remove" onclick={onClear} aria-label={`${clearLabel}: ${label}`}>{clearLabel}</button>
  {/if}
</div>
