<script lang="ts">
  import { PRESETS, PRESET_LABELS, type FieldSpec } from "#lib/automod/rules.ts";
  import type { Channel } from "./types.ts";
  import CheckList from "./ui/CheckList.svelte";
  import NumberField from "./ui/NumberField.svelte";
  import Select from "./ui/Select.svelte";
  import ToggleList from "./ui/ToggleList.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";

  let { spec, value, channels, onChange }: {
    spec: FieldSpec;
    value: unknown;
    channels: Channel[];
    onChange: (value: unknown) => void;
  } = $props();

  const selectedPresets = $derived(Array.isArray(value) ? value as string[] : spec.type === "presetList" ? spec.default : []);
  const selectedChannels = $derived(Array.isArray(value) ? value as string[] : spec.type === "channelList" ? spec.default : []);
  const list = $derived(Array.isArray(value) ? value as string[] : spec.type === "textList" ? spec.default : []);
</script>

{#if spec.type === "int"}
  <NumberField
    label={spec.label.ru}
    min={spec.min}
    max={spec.max}
    value={Number(value ?? spec.default)}
    onChange={onChange}
  />
{:else if spec.type === "toggle"}
  <ToggleRow label={spec.label.ru} checked={Boolean(value ?? spec.default)} onChange={onChange} />
{:else if spec.type === "enum"}
  <label>
    {spec.label.ru}
    <Select value={String(value ?? spec.default)} onChange={onChange} ariaLabel={spec.label.ru} options={spec.values.map(option => ({ value: option, label: spec.labels[option]?.ru ?? option }))} />
  </label>
{:else if spec.type === "presetList"}
  <div class="field-wide">
    <span class="field-label">{spec.label.ru}</span>
    <ToggleList label={spec.label.ru}>
      {#each PRESETS as preset (preset)}
        <ToggleRow
          label={PRESET_LABELS[preset].ru}
          checked={selectedPresets.includes(preset)}
          onChange={checked => onChange(checked ? [...selectedPresets, preset] : selectedPresets.filter(item => item !== preset))}
        />
      {/each}
    </ToggleList>
  </div>
{:else if spec.type === "channelList"}
  <div class="field-wide">
    <span class="field-label">{spec.label.ru}</span>
    <CheckList items={channels} selected={selectedChannels} channel onChange={onChange} label={spec.label.ru} />
  </div>
{:else}
  <label class="field-wide">
    {spec.label.ru}
    <textarea rows={2} value={list.join("\n")} placeholder={spec.placeholder} oninput={event => onChange(event.currentTarget.value.split("\n"))}></textarea>
    <span class="hint">{list.filter(Boolean).length}/{spec.maxItems}</span>
  </label>
{/if}
