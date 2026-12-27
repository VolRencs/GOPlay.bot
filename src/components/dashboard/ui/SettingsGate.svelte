<script lang="ts">
  import SectionError from "./SectionError.svelte";
  import SettingsSkeleton from "./SettingsSkeleton.svelte";

  let { error, loaded, onRetry, loading = "Загрузка настроек" }: {
    error: string | null;
    loaded: boolean;
    onRetry: () => void;
    loading?: string;
  } = $props();
</script>

{#if error}
  <SectionError message={error} {onRetry} />
{:else if !loaded}
  <SettingsSkeleton label={loading} />
{/if}
