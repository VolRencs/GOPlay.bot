<script lang="ts">
  import { untrack, type Component } from "svelte";
  import { Bot } from "@lucide/svelte";
  import Brand from "../Brand.svelte";
  import PageHeader from "../PageHeader.svelte";
  import SectionError from "./ui/SectionError.svelte";
  import SettingsSkeleton from "./ui/SettingsSkeleton.svelte";
  import ConfirmHost from "./ui/ConfirmHost.svelte";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import { TAB_DEFS, TAB_GROUPS, isTabKey, type TabKey } from "./tabs.ts";
  import { loadPanel } from "./panels.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { SERVER_FALLBACK_NAME } from "#lib/constants.ts";
  import { guildIconUrl } from "#lib/format.ts";

  let { initialTab }: { initialTab: TabKey } = $props();
  const dash = useDashboard();
  const resources = $derived(dash.resources);
  const resourcesError = $derived(dash.resourcesError);
  const isDirty = $derived(dash.isDirty);
  const guildId = dash.guildId;

  let tab = $state<TabKey>(untrack(() => initialTab));
  let savingAll = $state(false);
  let nudgeActive = $state(false);
  let nudgeTimer: number | null = null;
  let leaving = false;
  let barEl = $state<HTMLDivElement>();
  let ActivePanel = $state<Component | null>(null);

  const server = $derived(resources?.server ?? { name: SERVER_FALLBACK_NAME, icon: null });
  const serverIcon = $derived(guildIconUrl(guildId, server.icon));

  $effect(() => {
    const current = tab;
    let cancelled = false;
    ActivePanel = null;
    void loadPanel(current).then(component => {
      if (!cancelled) ActivePanel = component;
    });
    return () => { cancelled = true; };
  });

  function nudgeBar() {
    nudgeActive = true;
    const bar = barEl;
    if (bar && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      bar.getAnimations().forEach(animation => animation.cancel());
      bar.animate([
        { transform: "translateX(-50%)" },
        { transform: "translateX(-50%) translateX(-6px)", offset: .3 },
        { transform: "translateX(-50%) translateX(6px)", offset: .65 },
        { transform: "translateX(-50%)" },
      ], { duration: 550, easing: "cubic-bezier(.36, .07, .19, .97)" });
    }
    if (nudgeTimer !== null) window.clearTimeout(nudgeTimer);
    nudgeTimer = window.setTimeout(() => {
      nudgeTimer = null;
      nudgeActive = false;
    }, 900);
  }

  $effect(() => () => {
    if (nudgeTimer !== null) window.clearTimeout(nudgeTimer);
  });

  $effect(() => {
    void tab;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  });

  function switchTab(next: TabKey) {
    tab = next;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    const state = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    window.history.replaceState(state, "", url.toString());
  }

  function selectTab(next: TabKey) {
    if (next === tab) return;
    if (isDirty) nudgeBar();
    else switchTab(next);
  }

  async function saveAllFromBar() {
    if (savingAll) return;
    savingAll = true;
    try { await dash.saveAll(); } finally { savingAll = false; }
  }

  async function discardFromBar() {
    if (savingAll) return;
    if (!(await confirmAction("Сбросить все несохранённые изменения?", "Сбросить", "danger"))) return;
    dash.discardAll();
  }

  $effect(() => {
    if (!isDirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const blockLinks = (event: MouseEvent) => {
      if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]");
      if (!link || link.getAttribute("target") === "_blank" || link.hasAttribute("download")) return;
      if (!event.defaultPrevented) {
        event.preventDefault();
        nudgeBar();
      }
    };
    const guardUrl = window.location.href;
    const baseState = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    window.history.pushState({ ...baseState, goplayGuard: true }, "", guardUrl);
    const onPop = () => {
      if (window.confirm("Есть несохранённые изменения. Покинуть страницу?")) {
        leaving = true;
        window.removeEventListener("popstate", onPop);
      } else {
        window.history.pushState({ ...baseState, goplayGuard: true }, "", guardUrl);
        nudgeBar();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("popstate", onPop);
    document.addEventListener("click", blockLinks, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("click", blockLinks, true);
      const wasLeaving = leaving;
      leaving = false;
      if (!wasLeaving && (window.history.state as { goplayGuard?: boolean } | null)?.goplayGuard) {
        window.history.back();
      }
    };
  });
</script>

<main class={isDirty ? "settings-shell is-dirty" : "settings-shell"}>
  <aside class="sidebar" aria-label="Настройки сервера">
    <Brand href="/dashboard" />
    <label class="mobile-section-picker">
      <span class="mobile-section-picker-label">Раздел</span>
      <span class="mobile-section-select">
        <select value={tab} onchange={event => { if (isTabKey(event.currentTarget.value)) selectTab(event.currentTarget.value); }} aria-label="Раздел настроек">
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
              {const Icon = $derived(TAB_DEFS[key].icon)}
              <button type="button" class={tab === key ? "nav-item active" : "nav-item"} aria-current={tab === key ? "page" : undefined} onclick={() => selectTab(key)}>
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
    {#if !resourcesError || tab === "stats"}
      {#if ActivePanel}
        <ActivePanel />
      {:else}
        <SettingsSkeleton />
      {/if}
    {/if}
  </section>
  {#if isDirty}
    <div bind:this={barEl} class={nudgeActive ? "unsaved-float is-nudge" : "unsaved-float"} role="status">
      <span class="warn-dot" aria-hidden="true"></span>
      <span>Есть несохранённые изменения</span>
      <button type="button" class="btn success" disabled={savingAll} onclick={() => void saveAllFromBar()}>{savingAll ? "Сохраняем…" : "Сохранить"}</button>
      <button type="button" class="btn secondary" disabled={savingAll} onclick={() => void discardFromBar()}>Сбросить</button>
    </div>
  {/if}
  <ConfirmHost />
</main>
