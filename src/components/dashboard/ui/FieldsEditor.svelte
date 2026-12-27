<script lang="ts">
  import { ArrowDown, ArrowRight } from "@lucide/svelte";
  import { EMBED_LIMITS } from "#contracts/embeds.ts";
  import type { EmbedField } from "../types.ts";

  let { fields, onChange }: { fields: EmbedField[]; onChange: (fields: EmbedField[]) => void } = $props();
</script>

<div class="embed-fields">
  <div class="section-title"><strong>Поля</strong></div>
  {#each fields as field, index (index)}
    <div class="field-row-simple">
      <input
        value={field.name}
        maxlength={EMBED_LIMITS.fieldName}
        placeholder="Заголовок"
        aria-label={`Заголовок поля ${index + 1}`}
        oninput={e => onChange(fields.with(index, { ...field, name: e.currentTarget.value }))}
      />
      <textarea
        rows={2}
        value={field.value}
        maxlength={EMBED_LIMITS.fieldValue}
        placeholder="Текст"
        aria-label={`Текст поля ${index + 1}`}
        oninput={e => onChange(fields.with(index, { ...field, value: e.currentTarget.value }))}
      ></textarea>
      <div class="field-actions">
        <button
          type="button"
          class="btn secondary small"
          onclick={() => onChange(fields.with(index, { ...field, inline: !field.inline }))}
          title={field.inline ? "Поле в одну строку — идёт вбок. Нажмите, чтобы поставить в столбик." : "Поле столбиком — идёт вниз. Нажмите, чтобы поставить в одну строку."}
          aria-label={field.inline ? "Поле в одну строку" : "Поле столбиком"}
        >
          {#if field.inline}<ArrowRight size={16} />{:else}<ArrowDown size={16} />{/if}
        </button>
        <button type="button" class="btn danger small" onclick={() => onChange(fields.filter((_, n) => n !== index))}>Удалить</button>
      </div>
    </div>
  {/each}
  <button type="button" class="btn secondary" disabled={fields.length >= EMBED_LIMITS.fields} onclick={() => onChange([...fields, { name: "", value: "", inline: false }])}>Добавить поле</button>
</div>
