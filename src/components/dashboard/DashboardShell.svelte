<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack, type Component } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Bot, X } from "@lucide/svelte";
  import PageHeader from "../PageHeader.svelte";
  import DashboardSidebar from "./DashboardSidebar.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import ConfirmHost from "./ui/ConfirmHost.svelte";
  import { TAB_DEFS, TAB_GROUPS, isTabKey, loadPanel, type TabKey } from "./tabs.ts";
  import { createDashboardState, createLeaveGuard, setDashboardContext } from "./state.svelte.ts";
  import { SERVER_FALLBACK_NAME } from "#lib/constants.ts";
  import { guildIconUrl } from "#lib/format.ts";

  let { guildId, initialTab }: { guildId: string; initialTab: TabKey } = $props();
  const dash = createDashboardState(untrack(() => guildId));
  setDashboardContext(dash);
  const resources = $derived(dash.resources);
  const resourcesError = $derived(dash.resourcesError);
  const isDirty = $derived(dash.isDirty);

  let tab = $state<TabKey>(untrack(() => initialTab));
  let savingAll = $state(false);
  let nudgeActive = $state(false);
  let nudgeTimer: ReturnType<typeof setTimeout> | null = null;
  let rootEl: HTMLElement;
  let barEl = $state<HTMLDivElement>();
  let ActivePanel = $state<Component | null>(null);
  let panelLoadError = $state<string | null>(null);
  let panelReloadToken = $state(0);

  const reduceMotion = new MediaQuery("(prefers-reduced-motion: reduce)");
  const server = $derived(resources?.server ?? { name: SERVER_FALLBACK_NAME, icon: null });
  const serverIcon = $derived(guildIconUrl(guildId, server.icon));
  const sidebarGroups = $derived(TAB_GROUPS.map(group => ({
    label: group.label,
    items: group.keys.map(key => ({
      key,
      label: TAB_DEFS[key].nav,
      icon: TAB_DEFS[key].icon,
      onSelect: () => selectTab(key),
    })),
  })));

  $effect(() => {
    const current = tab;
    void panelReloadToken;
    let cancelled = false;
    panelLoadError = null;
    ActivePanel = null;
    void loadPanel(current).then(component => {
      if (!cancelled) ActivePanel = component;
    }, () => {
      if (!cancelled) panelLoadError = "Не удалось загрузить раздел. Проверьте соединение и попробуйте снова.";
    });
    return () => { cancelled = true; };
  });

  function nudgeBar() {
    nudgeActive = true;
    const bar = barEl;
    if (bar && !reduceMotion.current) {
      bar.getAnimations().forEach(animation => animation.cancel());
      bar.animate([
        { transform: "translateX(-50%)" },
        { transform: "translateX(-50%) translateX(-6px)", offset: .3 },
        { transform: "translateX(-50%) translateX(6px)", offset: .65 },
        { transform: "translateX(-50%)" },
      ], { duration: 550, easing: "cubic-bezier(.36, .07, .19, .97)" });
    }
    if (nudgeTimer !== null) clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => {
      nudgeTimer = null;
      nudgeActive = false;
    }, 900);
  }

  $effect(() => () => {
    if (nudgeTimer !== null) clearTimeout(nudgeTimer);
  });

  $effect(() => {
    void tab;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  });

  async function switchTab(next: TabKey) {
    if (next === tab || isDirty) return;
    const previous = tab;
    tab = next;
    const url = new URL(page.url.href);
    url.searchParams.set("tab", next);
    try {
      await goto(url, { shallow: true, replace: true });
    } catch {
      if (tab === next) tab = previous;
    }
  }

  function selectTab(next: TabKey) {
    if (next === tab) return;
    if (isDirty) nudgeBar();
    else void switchTab(next);
  }

  async function saveAllFromBar() {
    if (savingAll) return;
    savingAll = true;
    try { await dash.saveAll(); } finally { savingAll = false; }
  }

  function discardFromBar() {
    if (savingAll) return;
    dash.discardAll();
  }

  createLeaveGuard({
    isDirty: () => isDirty,
    message: "Есть несохранённые изменения. Покинуть страницу?",
    confirmLabel: "Покинуть",
    mode: "nudge",
    onBeforeBlock: () => {
      if (document.activeElement instanceof HTMLElement && rootEl?.contains(document.activeElement)) document.activeElement.blur();
    },
    onBlocked: nudgeBar,
  });
</script>

<main bind:this={rootEl} class={isDirty ? "settings-shell is-dirty" : "settings-shell"}>
  <DashboardSidebar
    ariaLabel="Настройки сервера"
    mobileLabel="Раздел настроек"
    active={tab}
    groups={sidebarGroups}
    onMobileChange={key => {
      if (!isTabKey(key)) return false;
      if (key === tab) return true;
      if (isDirty) { nudgeBar(); return false; }
      void switchTab(key);
      return true;
    }}
  />
  <section class="settings-content">
    <PageHeader
      back={{ href: "/dashboard", label: "Все серверы" }}
      eyebrow={`GOPLAY · ${server.name}`}
      title={TAB_DEFS[tab].title}
      description={TAB_DEFS[tab].description}
    >
      {#snippet icon()}
        {#if serverIcon}<img src={serverIcon} alt="" />{:else}<Bot size={24} />{/if}
      {/snippet}
    </PageHeader>
    {#if resourcesError}
      <SettingsGate error={resourcesError} loaded={false} onRetry={dash.reloadResources} />
    {/if}
    {#if panelLoadError}
      <SettingsGate error={panelLoadError} loaded={false} onRetry={() => { panelReloadToken++; }} />
    {:else if ActivePanel && (resources !== null || tab === "stats")}
      <ActivePanel />
    {:else if !resourcesError}
      <SettingsGate error={null} loaded={false} onRetry={dash.reloadResources} />
    {/if}
  </section>
  {#if isDirty}
    <div bind:this={barEl} class={nudgeActive ? "unsaved-float is-nudge" : "unsaved-float"} role="status">
      <span class="warn-dot" aria-hidden="true"></span>
      <span>Есть несохранённые изменения</span>
      <button type="button" class="btn success" disabled={savingAll} onclick={() => void saveAllFromBar()}>{savingAll ? "Сохраняем…" : "Сохранить"}</button>
      <button type="button" class="btn secondary" disabled={savingAll} onclick={discardFromBar}>Сбросить</button>
    </div>
  {/if}
  <ConfirmHost />
</main>
<div class="toast-stack" role="region" aria-label="Уведомления">
  {#each dash.toasts as toast (toast.id)}
    <div class={`toast toast-${toast.tone}`} role={toast.tone === "error" ? "alert" : "status"}>
      <span class="toast-dot" aria-hidden="true"></span>
      <span class="toast-text">{toast.text}</span>
      <button type="button" class="toast-close" aria-label="Закрыть уведомление" onclick={() => dash.dismissToast(toast.id)}><X size={14} /></button>
    </div>
  {/each}
</div>
