<script lang="ts">
  import { ArrowDown, ArrowRight, Image, User } from "@lucide/svelte";
  import { EMBED_LIMITS } from "#contracts/embeds.ts";
  import type { EmbedFieldsValue } from "#contracts/embeds.ts";
  import ColorRow from "./ColorRow.svelte";
  import ToggleRow from "./ToggleRow.svelte";
  import MediaField from "./MediaField.svelte";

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

  const descriptionUsed = $derived(value.description.length);
  const descriptionMax = EMBED_LIMITS.description;
</script>

<div class="embed-form" style={`border-left-color: ${color}`}>
  <ColorRow color={color} onChange={onColorChange} />
  {#if timestamp}
    <ToggleRow label="Показывать дату события в сообщении (Discord @time)" checked={timestamp.checked} onChange={timestamp.onChange} />
  {/if}
  {#if author}
    <div class="embed-author-row">
      <label class="labeled-field">
        <span>Имя автора</span>
        <input
          value={author.name}
          maxlength={EMBED_LIMITS.authorName}
          placeholder="Имя автора"
          oninput={event => author.onChange({ name: event.currentTarget.value })}
        />
      </label>
      {#if author.name}
        <label class="labeled-field">
          <span>Ссылка автора</span>
          <input
            value={author.url}
            maxlength={EMBED_LIMITS.url}
            placeholder="Ссылка автора https://…"
            oninput={event => author.onChange({ url: event.currentTarget.value })}
          />
        </label>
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
  <label class="labeled-field">
    <span>Заголовок</span>
    <input
      class="embed-title-input"
      value={value.title}
      maxlength={EMBED_LIMITS.title}
      placeholder="Заголовок"
      oninput={e => onChange({ title: e.currentTarget.value })}
    />
  </label>
  <label class="labeled-field">
    <span>Описание</span>
    <textarea
      class="embed-description-input"
      rows={6}
      value={value.description}
      maxlength={EMBED_LIMITS.description}
      placeholder="Описание"
      oninput={e => onChange({ description: e.currentTarget.value })}
    ></textarea>
  </label>
  <div class={descriptionUsed > descriptionMax * 0.9 ? "embed-usage is-near" : "embed-usage"} aria-label={`Использовано ${descriptionUsed} из ${descriptionMax} символов основного текста`}>
    <div class="embed-usage-head"><span>Основной текст</span><output>{descriptionUsed} / {descriptionMax}</output></div>
    <div class="embed-usage-track"><i style={`width: ${Math.min(100, descriptionUsed / descriptionMax * 100)}%`}></i></div>
  </div>
  <div class="embed-fields">
    <div class="section-title"><strong>Поля</strong></div>
    {#each value.fields as field, index (index)}
      <div class="field-row-simple">
        <label class="labeled-field">
          <span>Заголовок поля {index + 1}</span>
          <input
            value={field.name}
            maxlength={EMBED_LIMITS.fieldName}
            placeholder="Заголовок"
            oninput={e => onChange({ fields: value.fields.with(index, { ...field, name: e.currentTarget.value }) })}
          />
        </label>
        <label class="labeled-field">
          <span>Текст поля {index + 1}</span>
          <textarea
            rows={2}
            value={field.value}
            maxlength={EMBED_LIMITS.fieldValue}
            placeholder="Текст"
            oninput={e => onChange({ fields: value.fields.with(index, { ...field, value: e.currentTarget.value }) })}
          ></textarea>
        </label>
        <div class="field-actions">
          <button
            type="button"
            class="btn secondary small"
            onclick={() => onChange({ fields: value.fields.with(index, { ...field, inline: !field.inline }) })}
            title={field.inline ? "Поле в одну строку — идёт вбок. Нажмите, чтобы поставить в столбик." : "Поле столбиком — идёт вниз. Нажмите, чтобы поставить в одну строку."}
            aria-label={field.inline ? "Поле в одну строку" : "Поле столбиком"}
          >
            {#if field.inline}<ArrowRight size={16} />{:else}<ArrowDown size={16} />{/if}
          </button>
          <button type="button" class="btn danger small" onclick={() => onChange({ fields: value.fields.filter((_, n) => n !== index) })}>Удалить</button>
        </div>
      </div>
    {/each}
    <button type="button" class="btn secondary" disabled={value.fields.length >= EMBED_LIMITS.fields} onclick={() => onChange({ fields: [...value.fields, { name: "", value: "", inline: false }] })}>Добавить поле</button>
  </div>
  <label class="labeled-field">
    <span>Футер</span>
    <input
      class="embed-footer-input"
      value={value.footer}
      maxlength={EMBED_LIMITS.footer}
      placeholder="Футер"
      oninput={e => onChange({ footer: e.currentTarget.value })}
    />
  </label>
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
