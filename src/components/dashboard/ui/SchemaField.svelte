<script lang="ts">
  import { PRESETS, PRESET_LABELS, type FieldSpec } from "#lib/automod/rules.ts";
  import type { Channel } from "#contracts/dashboard.ts";
  import CheckList from "./CheckList.svelte";
  import NumberField from "./NumberField.svelte";
  import Select from "./Select.svelte";
  import ToggleList from "./ToggleList.svelte";
  import ToggleRow from "./ToggleRow.svelte";

  let { field, value, channels, onChange }: {
    field: FieldSpec;
    value: unknown;
    channels: Channel[];
    onChange: (value: unknown) => void;
  } = $props();

  const list = $derived(Array.isArray(value)
    ? value as string[]
    : field.type === "presetList" || field.type === "channelList" || field.type === "textList"
      ? field.default
      : []);
</script>

{#if field.type === "int"}
  <NumberField label={field.label.ru} min={field.min} max={field.max} value={Number(value ?? field.default)} live onChange={next => onChange(next)} />
{:else if field.type === "toggle"}
  <ToggleRow label={field.label.ru} checked={Boolean(value ?? field.default)} onChange={next => onChange(next)} />
{:else if field.type === "enum"}
  <label>
    {field.label.ru}
    <Select
      value={String(value ?? field.default)}
      onChange={onChange}
      ariaLabel={field.label.ru}
      options={field.values.map(option => ({ value: option, label: field.labels[option]?.ru ?? option }))}
    />
  </label>
{:else if field.type === "presetList"}
  <div class="field-wide">
    <span class="field-label">{field.label.ru}</span>
    <ToggleList label={field.label.ru}>
      {#each PRESETS as preset (preset)}
        <ToggleRow
          label={PRESET_LABELS[preset].ru}
          checked={list.includes(preset)}
          onChange={checked => onChange(checked ? [...list, preset] : list.filter(item => item !== preset))}
        />
      {/each}
    </ToggleList>
  </div>
{:else if field.type === "channelList"}
  <div class="field-wide">
    <span class="field-label">{field.label.ru}</span>
    <CheckList items={channels} selected={list} channel onChange={onChange} label={field.label.ru} />
  </div>
{:else}
  <label class="field-wide">
    {field.label.ru}
    <textarea rows={2} value={list.join("\n")} placeholder={field.placeholder} oninput={event => onChange(event.currentTarget.value.split("\n"))}></textarea>
    <span class="hint">{list.filter(Boolean).length}/{field.maxItems}</span>
  </label>
{/if}
