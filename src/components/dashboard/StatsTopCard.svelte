<script lang="ts">
  import { formatNumber } from "../../lib/format.ts";

  type TopRow = { key: string; name: string; value: number };

  let { title, rows, empty, rank = false }: {
    title: string;
    rows: TopRow[] | undefined;
    empty: string;
    rank?: boolean;
  } = $props();

</script>

<article class="card settings-card">
  <h2>{title}</h2>
  {#if rows?.length}
    <div class="top-list">
      {#each rows as row, index (row.key)}
        <div class={rank ? "top-item" : "top-item no-rank"}>
          {#if rank}<span class="top-rank">{index + 1}</span>{/if}
          <span class="top-name">{row.name}</span>
          <span class="top-value">{formatNumber(row.value)}</span>
        </div>
      {/each}
    </div>
  {:else}
    <p class="hint">{empty}</p>
  {/if}
</article>
