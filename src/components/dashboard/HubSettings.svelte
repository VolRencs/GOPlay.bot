<script lang="ts">
  import { untrack } from "svelte";
  import { enhance, type SubmitFunction } from "$app/forms";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { LogOut } from "@lucide/svelte";
  import { authClient } from "../../lib/auth-client.ts";
  import { createAsyncAction } from "./actions.svelte.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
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

  const applyTheme: SubmitFunction = ({ formData }) => {
    const previous = document.documentElement.dataset.theme ?? "";
    const next = String(formData.get("theme") ?? "");
    themePending = true;
    applyDocumentTheme(next);
    return async ({ result, update }) => {
      if (result.type !== "success" && previous && document.documentElement.dataset.theme === next) applyDocumentTheme(previous);
      themePending = false;
      await update({ reset: false });
    };
  };

  const saveNotifications: SubmitFunction = () => async ({ result, update }) => {
    if (result.type === "success") {
      notificationsDirty = false;
    } else {
      dmLevels = preferences.dmLevels;
      dmEvents = preferences.dmEvents;
      dmAppeals = preferences.dmAppeals;
      notificationsDirty = false;
    }
    await update({ reset: false });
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
      try { await goto("/", { refreshAll: true }); }
      catch { signOutError = "Не удалось перейти на главную. Обновите страницу."; }
    } else if (result === false) signOutError = "Не удалось выйти из аккаунта. Попробуйте ещё раз.";
  }
</script>

<section class="panel-stack">
  {#if page.form?.error}<p class="error-note" role="alert">⚠ {page.form.error}</p>{/if}
  {#if page.form?.saved}<p class="notice" role="status">✓ {page.form.saved}</p>{/if}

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
        <ToggleRow label="Повышение уровня" name="dmLevels" checked={dmLevels} onChange={value => { dmLevels = value; notificationsDirty = true; }} />
        <ToggleRow label="Напоминания о событиях" name="dmEvents" checked={dmEvents} onChange={value => { dmEvents = value; notificationsDirty = true; }} />
        <ToggleRow label="Статусы апелляций" name="dmAppeals" checked={dmAppeals} onChange={value => { dmAppeals = value; notificationsDirty = true; }} />
      </div>
      <div class="field-actions">
        <button type="submit" class="btn">Сохранить уведомления</button>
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
