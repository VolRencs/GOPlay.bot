<script lang="ts">
  import { cleanupTargetsM } from "#lib/labels.ts";
  import { apiJson } from "./api.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { createPanelAction } from "./hooks.svelte.ts";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { createSettingsTab } from "./settingsTab.svelte.ts";
  import { guildEndpoint, type LangCode, type LangDto } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const tab = createSettingsTab<LangDto, LangCode>({
    initial: "ru",
    fromGet: data => data.lang,
    toBody: lang => ({ lang }),
    loadError: "Не удалось загрузить язык бота.",
    saveError: "Не удалось сохранить язык бота.",
    savedMessage: "Язык сообщений бота сохранён.",
    settingsKey: "lang",
  });
  const value = $derived(tab.value);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);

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

<section class="panel-stack">
  <SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload}>
    <article class="card settings-card">
      <CardHeader title="Язык бота" muted="Язык ответов бота в Discord." />
      <Select
        value={value}
        onChange={next => tab.setValue(next === "en" ? "en" : "ru")}
        ariaLabel="Язык сообщений бота"
        options={[{ value: "ru", label: "Русский" }, { value: "en", label: "English" }]}
      />
    </article>
  </SettingsGate>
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
</section>
