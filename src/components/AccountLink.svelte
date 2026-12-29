<script lang="ts">
  import { ArrowRight } from "@lucide/svelte";
  import type { AccountAccess } from "../lib/access.ts";

  let { access }: { access: AccountAccess } = $props();

  const avatarSrc = $derived(access.authenticated ? access.image || "/bot-logo.avif" : "/bot-logo.avif");
  const useFallbackAvatar = (event: Event) => { (event.currentTarget as HTMLImageElement).src = "/bot-logo.avif"; };
</script>

{#if !access.authenticated}
  <a class="btn secondary small" href="/login"><span>Войти</span><ArrowRight size={16} /></a>
{:else}
  <a class="account-link" href="/dashboard?section=profile" aria-label="Личный кабинет" title="Личный кабинет">
    <img class="account-avatar" src={avatarSrc} alt="" onerror={useFallbackAvatar} />
  </a>
{/if}
