<script lang="ts">
  import type { Snippet } from "svelte";
  import SectionError from "./SectionError.svelte";
  import SettingsSkeleton from "./SettingsSkeleton.svelte";

  let { error, loaded, onRetry, loading = "Загрузка настроек", children }: {
    error: string | null;
    loaded: boolean;
    onRetry: () => void;
    loading?: string;
    children?: Snippet;
  } = $props();
</script>

{#if error}
  <SectionError message={error} {onRetry} />
{:else if !loaded}
  <SettingsSkeleton label={loading} />
{:else if children}
  {@render children()}
{/if}
