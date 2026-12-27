<script lang="ts">
  import { Image, User } from "@lucide/svelte";
  import { EMBED_LIMITS } from "#contracts/embeds.ts";
  import type { EmbedField } from "../types.ts";
  import ColorRow from "./ColorRow.svelte";
  import ToggleRow from "./ToggleRow.svelte";
  import EmbedFieldsEditor from "./EmbedFieldsEditor.svelte";
  import MediaField from "./MediaField.svelte";

  type EmbedFieldsValue = { title: string; description: string; footer: string; fields: EmbedField[] };
  type EmbedMediaSlot = {
    file: File | null;
    preview: string;
    saved: boolean;
    onPick: (file: File | null) => void;
    onClear: () => void;
  };
  type EmbedAuthorEditor = {
    name: string;
    url: string;
    icon: EmbedMediaSlot;
    onChange: (patch: { name?: string; url?: string }) => void;
  };

  let { color, onColorChange, value, onChange, image, thumbnail, author, timestamp }: {
    color: string;
    onColorChange: (color: string) => void;
    value: EmbedFieldsValue;
    onChange: (patch: Partial<EmbedFieldsValue>) => void;
    image: EmbedMediaSlot;
    thumbnail: EmbedMediaSlot;
    author?: EmbedAuthorEditor | undefined;
    timestamp?: { checked: boolean; onChange: (checked: boolean) => void } | undefined;
  } = $props();
</script>

<div class="embed-form" style={`border-left-color: ${color}`}>
  <ColorRow color={color} onChange={onColorChange} />
  {#if timestamp}
    <ToggleRow label="Показывать дату события в сообщении (Discord @time)" checked={timestamp.checked} onChange={timestamp.onChange} />
  {/if}
  {#if author}
    <div class="embed-author-row">
      <input
        value={author.name}
        maxlength={EMBED_LIMITS.authorName}
        placeholder="Имя автора"
        aria-label="Имя автора embed"
        oninput={event => author.onChange({ name: event.currentTarget.value })}
      />
      {#if author.name}
        <input
          value={author.url}
          maxlength={EMBED_LIMITS.url}
          placeholder="Ссылка автора https://…"
          aria-label="Ссылка автора embed"
          oninput={event => author.onChange({ url: event.currentTarget.value })}
        />
        <MediaField
          label="Иконка автора"
          file={author.icon.file}
          previewUrl={author.icon.preview}
          saved={author.icon.saved}
          onPick={author.icon.onPick}
          onClear={author.icon.onClear}
        >
          {#snippet icon()}<User size={18} />{/snippet}
        </MediaField>
      {/if}
    </div>
  {/if}
  <EmbedFieldsEditor {value} {onChange} />
  <div class="embed-bottom">
    <MediaField
      label="Основное изображение"
      file={image.file}
      previewUrl={image.preview}
      saved={image.saved}
      onPick={image.onPick}
      onClear={image.onClear}
      clearLabel="Удалить изображение"
    >
      {#snippet icon()}<Image size={18} />{/snippet}
    </MediaField>
    <MediaField
      label="Миниатюра"
      file={thumbnail.file}
      previewUrl={thumbnail.preview}
      saved={thumbnail.saved}
      onPick={thumbnail.onPick}
      onClear={thumbnail.onClear}
      clearLabel="Удалить миниатюру"
    >
      {#snippet icon()}<Image size={18} />{/snippet}
    </MediaField>
  </div>
</div>
