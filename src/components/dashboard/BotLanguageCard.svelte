<script lang="ts">
  import CardHeader from "./ui/CardHeader.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { createSettingsTab } from "./settingsTab.svelte.ts";
  import type { LangCode, LangDto } from "#contracts/dashboard.ts";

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
</script>

{#if loadError || saved === null}
  <SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload} />
{:else}
  <article class="card settings-card">
    <CardHeader title="Язык бота" muted="Язык ответов бота в Discord." />
    <Select
      value={value}
      onChange={next => tab.setValue(next === "en" ? "en" : "ru")}
      ariaLabel="Язык сообщений бота"
      options={[{ value: "ru", label: "Русский" }, { value: "en", label: "English" }]}
    />
  </article>
{/if}
