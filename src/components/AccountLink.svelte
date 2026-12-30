<script lang="ts">
  import { ArrowRight } from "@lucide/svelte";
  import type { AccountAccess } from "../contracts/dashboard.ts";

  let { access }: { access: AccountAccess } = $props();

  let failedSrc = $state<string | null>(null);
  const avatarImage = $derived(access.authenticated ? access.image : null);
  const avatarSrc = $derived(avatarImage && failedSrc !== avatarImage ? avatarImage : "/bot-logo.avif");
  const useFallbackAvatar = () => { if (avatarImage) failedSrc = avatarImage; };
</script>

{#if !access.authenticated}
  <a class="btn secondary small" href="/login"><span>Войти</span><ArrowRight size={16} /></a>
{:else}
  <a class="account-link" href="/dashboard?section=profile" aria-label="Личный кабинет" title="Личный кабинет">
    <img class="account-avatar" src={avatarSrc} alt="" onerror={useFallbackAvatar} />
  </a>
{/if}
