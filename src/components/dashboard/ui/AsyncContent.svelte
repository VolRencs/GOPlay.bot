<script lang="ts">
  import type { Snippet } from "svelte";
  import SettingsSkeleton from "./SettingsSkeleton.svelte";
  import SectionError from "./SectionError.svelte";

  let { loading, error, onRetry, empty, emptyText, children }: {
    loading: boolean;
    error: string | null;
    onRetry: () => void;
    empty: boolean;
    emptyText: string;
    children: Snippet;
  } = $props();
</script>

{#if loading}
  <SettingsSkeleton />
{:else if error}
  <SectionError message={error} {onRetry} />
{:else if empty}
  <div class="empty-state"><div><h2>{emptyText}</h2></div></div>
{:else}
  {@render children()}
{/if}
