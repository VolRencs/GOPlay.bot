<script lang="ts">
  import type { Snippet } from "svelte";
  import { X } from "@lucide/svelte";
  import { untrack } from "svelte";
  import { createDashboardState, setDashboardContext } from "./DashboardContext.svelte.ts";

  let { guildId, children }: { guildId: string; children: Snippet } = $props();
  const dash = createDashboardState(untrack(() => guildId));
  setDashboardContext(dash);
</script>

{@render children()}
<div class="toast-stack" role="region" aria-label="Уведомления">
  {#each dash.toasts as toast (toast.id)}
    <div class={`toast toast-${toast.tone}`} role={toast.tone === "error" ? "alert" : "status"}>
      <span class="toast-dot" aria-hidden="true"></span>
      <span class="toast-text">{toast.text}</span>
      <button type="button" class="toast-close" aria-label="Закрыть уведомление" onclick={() => dash.dismissToast(toast.id)}><X size={14} /></button>
    </div>
  {/each}
</div>
