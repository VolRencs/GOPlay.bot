<script lang="ts">
  let { label = "Загрузка настроек" }: { label?: string } = $props();
</script>

<section class="panel-stack" aria-busy="true" aria-label={label}>
  {#each [0, 1, 2] as index (index)}
    <article class="card settings-card skeleton-card">
      <span class="skeleton skeleton-title" aria-hidden="true"></span>
      <span class="skeleton skeleton-line" aria-hidden="true"></span>
      <span class="skeleton skeleton-line skeleton-line-short" aria-hidden="true"></span>
    </article>
  {/each}
</section>
