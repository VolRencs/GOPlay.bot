<script lang="ts">
  import { beforeNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack, type Component } from "svelte";
  import { on } from "svelte/events";
  import { MediaQuery } from "svelte/reactivity";
  import { Bot, X } from "@lucide/svelte";
  import Brand from "../Brand.svelte";
  import PageHeader from "../PageHeader.svelte";
  import SectionError from "./ui/SectionError.svelte";
  import SettingsSkeleton from "./ui/SettingsSkeleton.svelte";
  import ConfirmHost from "./ui/ConfirmHost.svelte";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import { TAB_DEFS, TAB_GROUPS, isTabKey, loadPanel, type TabKey } from "./tabs.ts";
  import { createDashboardState, setDashboardContext } from "./DashboardContext.svelte.ts";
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
  let leaveTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;
  let allowLeave = false;
  let confirmingLeave = false;
  let rootEl: HTMLElement;
  let barEl = $state<HTMLDivElement>();
  let ActivePanel = $state<Component | null>(null);
  let panelLoadError = $state<string | null>(null);
  let panelReloadToken = $state(0);

  const reduceMotion = new MediaQuery("(prefers-reduced-motion: reduce)");
  const noHover = new MediaQuery("(hover: none)");
  const server = $derived(resources?.server ?? { name: SERVER_FALLBACK_NAME, icon: null });
  const serverIcon = $derived(guildIconUrl(guildId, server.icon));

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

  function reveal(node: HTMLElement) {
    if (reduceMotion.current || noHover.current) return;
    return on(node, "pointermove", event => {
      const rect = node.getBoundingClientRect();
      node.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      node.style.setProperty("--my", `${event.clientY - rect.top}px`);
    });
  }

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
    destroyed = true;
    if (nudgeTimer !== null) clearTimeout(nudgeTimer);
    if (leaveTimer !== null) clearTimeout(leaveTimer);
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

  beforeNavigate(navigation => {
    if (allowLeave) { allowLeave = false; return; }
    if (navigation.shallow) return;
    if (document.activeElement instanceof HTMLElement && rootEl?.contains(document.activeElement)) document.activeElement.blur();
    if (!isDirty) return;
    navigation.cancel();
    if (navigation.type === "leave") return;
    if (navigation.type !== "popstate") {
      nudgeBar();
      return;
    }
    if (confirmingLeave) return;
    const delta = navigation.delta;
    if (!Number.isInteger(delta) || delta === 0) { nudgeBar(); return; }
    confirmingLeave = true;
    void confirmAction("Есть несохранённые изменения. Покинуть страницу?", "Покинуть", "danger").then(confirmed => {
      confirmingLeave = false;
      if (destroyed) return;
      if (!confirmed) { nudgeBar(); return; }
      allowLeave = true;
      window.history.go(delta);
      if (leaveTimer !== null) clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => { allowLeave = false; leaveTimer = null; }, 1500);
    });
  });
</script>

<main bind:this={rootEl} class={isDirty ? "settings-shell is-dirty" : "settings-shell"}>
  <aside class="sidebar" aria-label="Настройки сервера">
    <Brand href="/" />
    <label class="mobile-section-picker">
      <span class="mobile-section-select">
        <select value={tab} onchange={event => {
          const select = event.currentTarget;
          if (!isTabKey(select.value)) return;
          const next = select.value;
          selectTab(next);
          if (select.value !== tab) select.value = tab;
        }} aria-label="Раздел настроек">
          {#each TAB_GROUPS as group (group.label)}
            <optgroup label={group.label}>
              {#each group.keys as key (key)}
                <option value={key}>{TAB_DEFS[key].nav}</option>
              {/each}
            </optgroup>
          {/each}
        </select>
      </span>
    </label>
    <div class="sidebar-groups">
      {#each TAB_GROUPS as group (group.label)}
        <section class="sidebar-group">
          <p class="sidebar-group-label">{group.label}</p>
          <div class="sidebar-group-items">
            {#each group.keys as key (key)}
              {const Icon = TAB_DEFS[key].icon}
              <button type="button" class={tab === key ? "nav-item active" : "nav-item"} aria-current={tab === key ? "page" : undefined} onclick={() => selectTab(key)} {@attach reveal}>
                <Icon size={18} />{TAB_DEFS[key].nav}
              </button>
            {/each}
          </div>
        </section>
      {/each}
    </div>
  </aside>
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
      <SectionError message={resourcesError} onRetry={dash.reloadResources} />
    {/if}
    {#if panelLoadError}
      <SectionError message={panelLoadError} onRetry={() => { panelReloadToken++; }} />
    {:else if ActivePanel && (resources !== null || tab === "stats")}
      <ActivePanel />
    {:else if !resourcesError}
      <SettingsSkeleton />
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
