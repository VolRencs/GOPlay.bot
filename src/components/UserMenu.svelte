<script lang="ts">
  import { ArrowRight, Check, LogOut, ShieldCheck, X } from "@lucide/svelte";
  import { createAsyncAction } from "./dashboard/actions.svelte.ts";
  import type { AccountAccess } from "../lib/access.ts";

  let { access }: { access: AccountAccess } = $props();

  let open = $state(false);
  let signOutError = $state("");
  let rootEl = $state<HTMLDivElement>();
  const action = createAsyncAction();

  $effect(() => {
    if (!open) return;
    const onPointerDown = (event: Event) => {
      if (!rootEl?.contains(event.target as Node)) open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") open = false;
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  });

  async function signOut() {
    signOutError = "";
    const result = await action.run(async () => {
      try {
        const { authClient } = await import("../lib/auth-client.ts");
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
    if (result === true) window.location.assign("/");
    else if (result === false) signOutError = "Не удалось выйти из аккаунта. Попробуйте ещё раз.";
  }
</script>

{#if !access.authenticated}
  <a class="btn secondary small" href="/login"><span>Войти</span><ArrowRight size={16} /></a>
{:else}
  <div class="user-menu" bind:this={rootEl}>
    <button type="button" class="user-menu-trigger" aria-haspopup="menu" aria-expanded={open} aria-label="Меню аккаунта" onclick={() => { open = !open; }}>
      <img class="user-menu-avatar" src={access.image || "/bot-logo.avif"} alt="" onerror={event => { (event.currentTarget as HTMLImageElement).src = "/bot-logo.avif"; }} />
    </button>
    {#if open}
      <div class="user-menu-dropdown" role="menu">
        <div class="user-menu-header">
          <img class="user-menu-avatar large" src={access.image || "/bot-logo.avif"} alt="" onerror={event => { (event.currentTarget as HTMLImageElement).src = "/bot-logo.avif"; }} />
          <div>
            <strong>{access.name}</strong>
            <code>Discord ID: {access.discordId}</code>
          </div>
        </div>
        <div class="user-menu-statuses">
          <span class={access.allowed ? "user-status ok" : "user-status bad"}>
            {#if access.allowed}<Check size={14} />{:else}<X size={14} />{/if}
            {access.allowed ? "Доступ к Dashboard разрешён" : "Доступ к Dashboard запрещён"}
          </span>
          <span class={access.canManage ? "user-status ok" : "user-status bad"}>
            {#if access.canManage}<ShieldCheck size={14} />{:else}<X size={14} />{/if}
            {access.canManage ? "Есть права на добавление и редактирование" : "Нет прав на добавление и редактирование"}
          </span>
        </div>
        {#if access.isAdmin}<a class="btn" href="/admin">Админ панель <ShieldCheck size={15} /></a>{/if}
        {#if access.allowed && access.canManage}<a class="btn" href="/dashboard">Панель управления <ArrowRight size={15} /></a>{/if}
        {#if signOutError}<p class="error-note" role="alert">⚠ {signOutError}</p>{/if}
        <button type="button" class="btn danger" onclick={() => void signOut()} disabled={action.busy}>
          <LogOut size={15} />{action.busy ? "Выход…" : "Выйти из аккаунта"}
        </button>
      </div>
    {/if}
  </div>
{/if}
