<script lang="ts">
  import { untrack } from "svelte";
  import { enhance, type SubmitFunction } from "$app/forms";
  import { beforeNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { LogOut } from "@lucide/svelte";
  import { authClient } from "../../lib/auth-client.ts";
  import { createAsyncAction } from "./actions.svelte.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import { THEMES, isThemeId, themeColor } from "../../lib/themes.ts";
  import type { UserPreferencesDto } from "#contracts/dashboard.ts";

  let { preferences, discordId }: { preferences: UserPreferencesDto; discordId: string } = $props();

  let signOutError = $state("");
  const signOutAction = createAsyncAction();
  let dmLevels = $state(untrack(() => preferences.dmLevels));
  let dmEvents = $state(untrack(() => preferences.dmEvents));
  let dmAppeals = $state(untrack(() => preferences.dmAppeals));
  let notificationsDirty = $state(false);
  let themePending = $state(false);
  let savingNotifications = $state(false);
  let allowLeave = false;
  let confirmingLeave = false;
  let leaveTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => () => { if (leaveTimer) clearTimeout(leaveTimer); });

  beforeNavigate(navigation => {
    if (allowLeave) { allowLeave = false; return; }
    if (!notificationsDirty) return;
    navigation.cancel();
    if (confirmingLeave) return;
    const message = "Несохранённые настройки уведомлений будут потеряны. Покинуть страницу?";
    if (navigation.type === "popstate") {
      const delta = navigation.delta;
      if (!Number.isInteger(delta) || delta === 0) return;
      confirmingLeave = true;
      void confirmAction(message, "Покинуть", "danger").then(confirmed => {
        confirmingLeave = false;
        if (!confirmed) return;
        allowLeave = true;
        window.history.go(delta);
        if (leaveTimer) clearTimeout(leaveTimer);
        leaveTimer = setTimeout(() => { allowLeave = false; leaveTimer = null; }, 1500);
      });
      return;
    }
    const target = navigation.to?.url;
    if (!target) return;
    confirmingLeave = true;
    void confirmAction(message, "Покинуть", "danger").then(confirmed => {
      confirmingLeave = false;
      if (!confirmed) return;
      allowLeave = true;
      void goto(target).catch(() => { allowLeave = false; });
    });
  });

  $effect.pre(() => {
    if (notificationsDirty) return;
    dmLevels = preferences.dmLevels;
    dmEvents = preferences.dmEvents;
    dmAppeals = preferences.dmAppeals;
  });

  function applyDocumentTheme(theme: string): void {
    if (!isThemeId(theme)) return;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColor(theme));
  }

  const applyTheme: SubmitFunction = ({ formData, cancel }) => {
    if (themePending) { cancel(); return; }
    const previous = preferences.theme;
    const next = String(formData.get("theme") ?? "");
    themePending = true;
    applyDocumentTheme(next);
    return async ({ result, update }) => {
      try {
        if (result.type !== "success" && document.documentElement.dataset.theme === next) applyDocumentTheme(previous);
        await update({ reset: false });
      } finally {
        themePending = false;
      }
    };
  };

  const saveNotifications: SubmitFunction = ({ cancel }) => {
    if (savingNotifications) { cancel(); return; }
    savingNotifications = true;
    return async ({ result, update }) => {
      try {
        await update({ reset: false });
        if (result.type === "success") notificationsDirty = false;
      } finally {
        savingNotifications = false;
      }
    };
  };

  async function signOut() {
    signOutError = "";
    const result = await signOutAction.run(async () => {
      try {
        const response = await authClient.signOut();
        if (response && typeof response === "object" && "error" in response && response.error) return false;
      } catch {
        return false;
      }
      try {
        for (let index = sessionStorage.length - 1; index >= 0; index--) {
          const key = sessionStorage.key(index);
          if (key?.startsWith("goplay-draft-")) sessionStorage.removeItem(key);
        }
      } catch { /* ignore */ }
      return true;
    });
    if (result === true) {
      allowLeave = true;
      try { await goto("/", { refreshAll: true }); }
      catch { allowLeave = false; signOutError = "Не удалось перейти на главную. Обновите страницу."; }
    } else if (result === false) signOutError = "Не удалось выйти из аккаунта. Попробуйте ещё раз.";
  }
</script>

<section class="panel-stack">
  {#if page.form?.error}<p class="error-note" role="alert">⚠ {page.form.error}</p>{/if}
  {#if page.form?.saved && !notificationsDirty && !themePending}<p class="notice" role="status">✓ {page.form.saved}</p>{/if}

  <article class="card settings-card">
    <CardHeader title="Внешний вид" muted="Тема применяется ко всему интерфейсу и сохраняется за аккаунтом." />
    <form class="settings-stack" method="post" action="/dashboard?section=settings&/setTheme" {@attach enhance(applyTheme)}>
      <div class="theme-grid" role="group" aria-label="Тема оформления">
        {#each THEMES as theme (theme.id)}
          <button type="submit" name="theme" value={theme.id} class={preferences.theme === theme.id ? "theme-card active" : "theme-card"} aria-pressed={preferences.theme === theme.id} disabled={themePending}>
            <span class={`theme-preview is-${theme.id}`} style={`--preview-ink:${theme.preview[0]};--preview-panel:${theme.preview[1]};--preview-primary:${theme.preview[2]};--preview-accent:${theme.preview[3]};--preview-glow:${theme.preview[4]};--preview-secondary:${theme.preview[5]}`}></span>
            <strong>{theme.label}</strong>
          </button>
        {/each}
      </div>
    </form>
  </article>

  <article class="card settings-card">
    <CardHeader title="Уведомления" muted="Какие события бот может присылать вам в личные сообщения." />
    <form class="settings-stack" method="post" action="/dashboard?section=settings&/saveNotifications" {@attach enhance(saveNotifications)}>
      <div class="toggle-list">
        <ToggleRow label="Повышение уровня" name="dmLevels" checked={dmLevels} disabled={savingNotifications} onChange={value => { dmLevels = value; notificationsDirty = true; }} />
        <ToggleRow label="Напоминания о событиях" name="dmEvents" checked={dmEvents} disabled={savingNotifications} onChange={value => { dmEvents = value; notificationsDirty = true; }} />
        <ToggleRow label="Статусы апелляций" name="dmAppeals" checked={dmAppeals} disabled={savingNotifications} onChange={value => { dmAppeals = value; notificationsDirty = true; }} />
      </div>
      <div class="field-actions">
        <button type="submit" class="btn" disabled={savingNotifications || !notificationsDirty}>{savingNotifications ? "Сохраняем…" : "Сохранить уведомления"}</button>
      </div>
    </form>
  </article>

  <article class="card settings-card">
    <CardHeader title="Аккаунт" muted="Ваш Discord-аккаунт и выход из аккаунта." />
    <p class="muted">Discord ID: <code>{discordId}</code></p>
    <div class="row-actions">
      <button type="button" class="btn danger" onclick={() => void signOut()} disabled={signOutAction.busy}>
        <LogOut size={15} />{signOutAction.busy ? "Выход…" : "Выйти из аккаунта"}
      </button>
    </div>
    {#if signOutError}<p class="error-note" role="alert">⚠ {signOutError}</p>{/if}
  </article>
</section>
