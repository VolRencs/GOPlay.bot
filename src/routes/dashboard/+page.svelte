<script lang="ts">
  import { goto } from "$app/navigation";
  import { Bot, Server, Settings, ShieldCheck, User } from "@lucide/svelte";
  import Brand from "#components/Brand.svelte";
  import PageHeader from "#components/PageHeader.svelte";
  import AccountLink from "#components/AccountLink.svelte";
  import AdminPanel from "#components/dashboard/AdminPanel.svelte";
  import HubProfile from "#components/dashboard/HubProfile.svelte";
  import HubSettings from "#components/dashboard/HubSettings.svelte";
  import StatusPill from "#components/dashboard/ui/StatusPill.svelte";
  import ConfirmHost from "#components/dashboard/ui/ConfirmHost.svelte";
  import { guildIconUrl } from "#lib/format.ts";
  import type { PageData } from "./$types";

  type Section = "servers" | "profile" | "admin" | "settings";
  type SectionMeta = { key: Section; label: string; title: string; description: string; icon: typeof Server };
  const SERVERS_SECTION: SectionMeta = { key: "servers", label: "Серверы", title: "Ваши серверы", description: "Выберите сервер, чтобы настроить бота.", icon: Server };
  const SECTIONS: SectionMeta[] = [
    SERVERS_SECTION,
    { key: "profile", label: "Профиль", title: "Личный кабинет", description: "Ваша статистика, события, наказания и апелляции.", icon: User },
    { key: "admin", label: "Администрирование", title: "Администрирование", description: "Управление ботом и его серверами.", icon: ShieldCheck },
    { key: "settings", label: "Настройки", title: "Настройки", description: "Оформление, уведомления и данные аккаунта.", icon: Settings },
  ];

  let { data }: { data: PageData } = $props();
  const visibleSections = $derived(SECTIONS.filter(section => section.key !== "admin" || data.access.isAdmin));
  const active = $derived(SECTIONS.find(section => section.key === data.section) ?? SERVERS_SECTION);
  const ActiveIcon = $derived(active.icon);
</script>

<svelte:head>
  <title>{active.title} · GOPlay</title>
</svelte:head>

<main class="settings-shell">
  <aside class="sidebar" aria-label="Центр управления">
    <Brand href="/" />
    <label class="mobile-section-picker">
      <span class="mobile-section-select">
        <select
          value={data.section}
          onchange={event => {
            const next = event.currentTarget.value;
            if (SECTIONS.some(section => section.key === next)) void goto(`/dashboard?section=${next}`);
          }}
          aria-label="Раздел центра управления"
        >
          {#each visibleSections as section (section.key)}
            <option value={section.key}>{section.label}</option>
          {/each}
        </select>
      </span>
    </label>
    <div class="sidebar-groups">
      <section class="sidebar-group">
        <p class="sidebar-group-label">Центр управления</p>
        <div class="sidebar-group-items">
          {#each visibleSections as section (section.key)}
            {const Icon = $derived(section.icon)}
            <a class={data.section === section.key ? "nav-item active" : "nav-item"} href={`/dashboard?section=${section.key}`} aria-current={data.section === section.key ? "page" : undefined}>
              <Icon size={18} />{section.label}
            </a>
          {/each}
        </div>
      </section>
    </div>
  </aside>

  <section class="settings-content">
    <PageHeader eyebrow="GOPLAY · ЦЕНТР УПРАВЛЕНИЯ" title={active.title} description={active.description}>
      {#snippet icon()}<ActiveIcon size={22} />{/snippet}
      {#snippet actions()}
        {#if data.section === "servers" && data.guilds.length > 0}<StatusPill tone="pill-accent">Серверов: {data.guilds.length}</StatusPill>{/if}
        {#if data.section === "servers" && data.access.allowed}<a class="btn secondary" href={data.inviteUrl}><Bot size={18} />Добавить бота</a>{/if}
        <AccountLink access={data.access} />
      {/snippet}
    </PageHeader>

    {#if data.section === "admin"}
      {#if data.access.isAdmin}
        <AdminPanel />
      {:else}
        <p class="error-note" role="alert">⚠ Администрирование доступно только владельцу бота.</p>
      {/if}
    {:else if !data.access.allowed}
      <p class="error-note" role="alert">⚠ У этого аккаунта нет доступа к панели.</p>
    {:else if data.section === "servers"}
      {#if data.loadError}
        <p class="error-note" role="alert">⚠ {data.loadError} <a href="/dashboard?section=servers" class="btn secondary small">Повторить</a></p>
      {:else if data.guilds.length}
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
    {:else if data.section === "profile"}
      {#if data.profile}
        <HubProfile profile={data.profile} />
      {:else}
        <p class="muted">Не удалось загрузить профиль.</p>
      {/if}
    {:else if data.section === "settings"}
      {#if data.preferences}
        <HubSettings preferences={data.preferences} discordId={data.access.authenticated ? data.access.discordId : ""} />
      {:else}
        <p class="muted">Не удалось загрузить настройки.</p>
      {/if}
    {/if}
  </section>
  <ConfirmHost />
</main>
