<script lang="ts">
  import { cleanupTargetsM } from "#lib/labels.ts";
  import { apiJson } from "./api.ts";
  import { createPanelAction } from "./hooks.svelte.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { guildEndpoint } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const panelAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });
  let active = $state<string | null>(null);

  const runCleanup = async (target: (typeof cleanupTargetsM)[number]) => {
    if (!(await confirmAction(target.confirm.ru, "Очистить", "danger"))) return;
    active = target.key;
    try {
      await panelAction.run(
        () => apiJson<{ removed?: number; warning?: string }>(guildEndpoint(guildId, "cleanup"), "POST", { target: target.key }, "Не удалось очистить данные."),
        data => {
          const removedCount = data.removed ?? 0;
          const warning = data.warning ? ` ${data.warning}` : "";
          return { message: `${target.done.ru}${removedCount ? ` Удалено записей: ${removedCount}.` : ""}${target.key === "audit" ? " Запись об очистке останется в журнале." : ""}${warning}`, ...(data.warning ? { tone: "warn" as const } : {}) };
        },
      );
    } finally {
      active = null;
    }
  };
</script>

<article class="card settings-card">
  <CardHeader title="Очистка данных сервера" />
  <div class="cleanup-list">
    {#each cleanupTargetsM as target (target.key)}
      <div class="cleanup-item">
        <div>
          <strong>{target.label.ru}</strong>
          <p class="muted">{target.description.ru}</p>
        </div>
        <button type="button" class="btn danger" disabled={panelAction.busy} onclick={() => void runCleanup(target)}>
          {active === target.key ? "Очищаем…" : "Очистить"}
        </button>
      </div>
    {/each}
  </div>
</article>
