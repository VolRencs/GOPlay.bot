<script lang="ts">
  import { Check, Volume2 } from "@lucide/svelte";
  import type { ChannelKind } from "#contracts/dashboard.ts";

  let { items, selected, onChange, channel = false, label }: {
    items: { id: string; name: string; kind?: ChannelKind }[];
    selected: string[];
    onChange: (ids: string[]) => void;
    channel?: boolean;
    label?: string;
  } = $props();

  const selectedSet = $derived(new Set(selected));
  const itemIds = $derived(new Set(items.map(item => item.id)));
  const missing = $derived([...selectedSet].filter(id => !itemIds.has(id)));

  const toggle = (id: string) => onChange(
    selectedSet.has(id) ? selected.filter(value => value !== id) : [...selected, id],
  );
</script>

<div class="choice-list" role="group" aria-label={label}>
  {#each items as item (item.id)}
    {const active = $derived(selectedSet.has(item.id))}
    <button
      type="button"
      aria-pressed={active}
      class={active ? "choice-item selected" : "choice-item"}
      onclick={() => toggle(item.id)}
    >
      <span class="choice-check" aria-hidden="true">{#if active}<Check size={14} />{/if}</span>
      <span class="choice-label">
        {#if item.kind === "voice"}
          <Volume2 size={14} class="choice-channel-icon" aria-hidden="true" />
        {:else if channel}
          <span class="choice-channel-icon" aria-hidden="true">#</span>
        {/if}
        <span>{item.name}</span>
      </span>
    </button>
  {/each}
  {#each missing as id (id)}
    <button
      type="button"
      aria-pressed={true}
      class="choice-item selected"
      onclick={() => onChange(selected.filter(value => value !== id))}
    >
      <span class="choice-check" aria-hidden="true"><Check size={14} /></span>
      <span>{channel ? "# " : ""}{id} · удалён{channel ? "ный канал" : "ная роль"}</span>
    </button>
  {/each}
  {#if !items.length && !missing.length}
    <span class="hint">Нет доступных вариантов.</span>
  {/if}
</div>
