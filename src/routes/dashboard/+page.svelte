<script lang="ts">
  import { Bot } from "@lucide/svelte";
  import SiteHeader from "#components/SiteHeader.svelte";
  import PageHeader from "#components/PageHeader.svelte";
  import StatusPill from "#components/dashboard/ui/StatusPill.svelte";
  import { guildIconUrl } from "#lib/format.ts";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<main class="container page">
  <SiteHeader access={data.access} />
  <PageHeader
    eyebrow="GOPLAY · DASHBOARD"
    title="Ваши серверы"
    description="Выберите сервер, чтобы настроить бота."
  >
    {#snippet actions()}
      {#if data.guilds.length > 0}<StatusPill tone="pill-accent">Серверов: {data.guilds.length}</StatusPill>{/if}
      <a class="btn secondary" href={data.inviteUrl}><Bot size={18} />Добавить бота</a>
    {/snippet}
  </PageHeader>
  {#if !data.access.allowed}<p class="error-note" role="alert">⚠ У этого аккаунта нет доступа к панели.</p>{/if}
  {#if data.loadError}
    <p class="error-note" role="alert">⚠ {data.loadError} <a href="/dashboard" class="btn secondary small">Повторить</a></p>
  {/if}
  {#if data.access.allowed && !data.loadError}
    {#if data.guilds.length}
      <section class="guild-grid">
        {#each data.guilds as guild (guild.id)}
          {const icon = $derived(guildIconUrl(guild.id, guild.icon))}
          <a class="guild-card" href={`/dashboard/${guild.id}`}>
            <div class="guild-avatar">{#if icon}<img src={icon} alt="" />{:else}{guild.name[0]}{/if}</div>
            <div class="guild-card-copy">
              <h2>{guild.name}</h2>
              <span class="muted">Настроить сервер</span>
            </div>
            <span class="guild-card-arrow" aria-hidden="true">→</span>
          </a>
        {/each}
      </section>
    {:else}
      <article class="card empty-state">
        <span class="tile"><Bot size={20} /></span>
        <h2>Серверов пока нет</h2>
        <p>Добавьте бота на сервер, где у вас есть право «Управление сервером», и он появится здесь.</p>
        <a class="btn" href={data.inviteUrl}><Bot size={18} />Добавить бота</a>
      </article>
    {/if}
  {/if}
</main>
