<script lang="ts">
  import type { Snippet } from "svelte";
  import SectionError from "./SectionError.svelte";
  import SettingsSkeleton from "./SettingsSkeleton.svelte";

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
  <SectionError message={error} {onRetry} />
{:else if !loaded}
  <SettingsSkeleton label={loading} />
{:else if empty}
  <div class="empty-state"><h2>{emptyText}</h2></div>
{:else if children}
  {@render children()}
{/if}
