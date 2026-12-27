<script lang="ts">
  import { EMBED_LIMITS } from "#contracts/embeds.ts";
  import type { EmbedField } from "../types.ts";
  import FieldsEditor from "./FieldsEditor.svelte";
  import EmbedTextUsage from "./EmbedTextUsage.svelte";

  type EmbedFieldsValue = { title: string; description: string; footer: string; fields: EmbedField[] };

  let { value, onChange }: { value: EmbedFieldsValue; onChange: (patch: Partial<EmbedFieldsValue>) => void } = $props();
</script>

<input
  class="embed-title-input"
  value={value.title}
  maxlength={EMBED_LIMITS.title}
  placeholder="Заголовок"
  aria-label="Заголовок embed"
  oninput={e => onChange({ title: e.currentTarget.value })}
/>
<textarea
  class="embed-description-input"
  rows={6}
  value={value.description}
  maxlength={EMBED_LIMITS.description}
  placeholder="Описание"
  aria-label="Описание embed"
  oninput={e => onChange({ description: e.currentTarget.value })}
></textarea>
<EmbedTextUsage value={value.description} />
<FieldsEditor fields={value.fields} onChange={fields => onChange({ fields })} />
<input
  class="embed-footer-input"
  value={value.footer}
  maxlength={EMBED_LIMITS.footer}
  placeholder="Футер"
  aria-label="Футер embed"
  oninput={e => onChange({ footer: e.currentTarget.value })}
/>
