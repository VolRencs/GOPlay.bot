<script lang="ts">
  import Skeleton from "./Skeleton.svelte";

  let { label = "Загрузка настроек" }: { label?: string } = $props();
</script>

<section class="panel-stack" aria-busy="true" aria-label={label}>
  {#each [0, 1, 2] as index (index)}
    <article class="card settings-card skeleton-card">
      <Skeleton className="skeleton-title" />
      <Skeleton className="skeleton-line" />
      <Skeleton className="skeleton-line skeleton-line-short" />
    </article>
  {/each}
</section>
