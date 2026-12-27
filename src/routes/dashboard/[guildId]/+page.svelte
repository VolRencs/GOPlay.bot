<script lang="ts">
  import { page } from "$app/state";
  import DashboardProvider from "#components/dashboard/DashboardProvider.svelte";
  import DashboardShell from "#components/dashboard/DashboardShell.svelte";
  import { isTabKey, type TabKey } from "#components/dashboard/tabs.ts";

  const guildId = $derived(page.params.guildId ?? "");
  const initialTab: TabKey = $derived.by(() => {
    const requested = page.url.searchParams.get("tab") ?? "";
    return isTabKey(requested) ? requested : "stats";
  });
</script>

{#key guildId}
  <DashboardProvider {guildId}>
    <DashboardShell {initialTab} />
  </DashboardProvider>
{/key}
