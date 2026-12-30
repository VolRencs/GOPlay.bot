<script lang="ts">
  import type { Snippet } from "svelte";

  let { error, loaded, onRetry, loading = "Загрузка настроек", empty = false, emptyText, children }: {
    error: string | null;
    loaded: boolean;
    onRetry: () => void;
    loading?: string;
    empty?: boolean;
    emptyText?: string;
    children?: Snippet;
  } = $props();
</script>

{#if error}
  <div class="card settings-card" role="alert">
    <p class="error-note">⚠ {error}</p>
    <button type="button" class="btn secondary" onclick={onRetry}>Повторить</button>
  </div>
{:else if !loaded}
  <section class="panel-stack" aria-busy="true" aria-label={loading}>
    {#each [0, 1, 2] as index (index)}
      <article class="card settings-card skeleton-card">
        <span class="skeleton skeleton-title" aria-hidden="true"></span>
        <span class="skeleton skeleton-line" aria-hidden="true"></span>
        <span class="skeleton skeleton-line skeleton-line-short" aria-hidden="true"></span>
      </article>
    {/each}
  </section>
{:else if empty}
  <div class="empty-state"><h2>{emptyText}</h2></div>
{:else if children}
  {@render children()}
{/if}
