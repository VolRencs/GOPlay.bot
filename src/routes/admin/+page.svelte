<script lang="ts">
  import "../../styles/app.css";
  import SiteHeader from "#components/SiteHeader.svelte";
  import PageHeader from "#components/PageHeader.svelte";
  import AdminPanel from "#components/dashboard/AdminPanel.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>Администрирование · GOPlay</title>
</svelte:head>

<main class="container page">
  <SiteHeader access={data.access} />
  <PageHeader
    eyebrow="GOPLAY · АДМИН"
    title="Администрирование"
    description="Управление ботом и его серверами."
  />
  {#if data.access.isAdmin}
    <AdminPanel />
  {:else}
    <p class="error-note" role="alert">⚠ Админ-панель доступна только владельцу бота.</p>
  {/if}
</main>
