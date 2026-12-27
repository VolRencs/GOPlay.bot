<script lang="ts">
  import { LOG_DEFS, LOG_GROUPS, logGroupEvents, type LogGroupKey, type LogType } from "#lib/logging/registry.ts";
  import { loggingDefaults, fromDto, type LoggingDto } from "#contracts/logging.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { createSettingsTab } from "./settingsTab.svelte.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import Select from "./ui/Select.svelte";
  import ToggleList from "./ui/ToggleList.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { channelOptions } from "./ui/channels.ts";

  const dash = useDashboard();
  const resources = $derived(dash.resources);
  const tab = createSettingsTab<LoggingDto, LoggingDto>({
    initial: loggingDefaults,
    fromGet: fromDto,
    toBody: dto => ({ channelId: dto.channelId, categories: { ...dto.categories } }),
    loadError: "Не удалось загрузить настройки логов.",
    saveError: "Не удалось сохранить настройки логов.",
    savedMessage: "Настройки логов сохранены.",
    settingsKey: "logging",
  });
  let selectedGroup = $state<LogGroupKey>("members");
  const value = $derived(tab.value);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);
  const channels = $derived(resources?.channels ?? []);
  const categories = $derived(value.categories);
  const groupEvents = $derived(logGroupEvents(selectedGroup));
  const groupEnabled = $derived(groupEvents.filter(type => categories[type]).length);
  const group = $derived(LOG_GROUPS.find(item => item.key === selectedGroup)!);

  const setCategory = (type: LogType, enabled: boolean) => tab.setValue({ ...value, categories: { ...categories, [type]: enabled } });
  const toggleGroup = () => {
    const enabled = groupEnabled < groupEvents.length;
    const next = { ...categories };
    for (const type of groupEvents) next[type] = enabled;
    tab.setValue({ ...value, categories: next });
  };
</script>

{#if loadError || saved === null}
  <SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload} />
{:else}
  <section class="panel-stack">
    <article class="card settings-card">
      <CardHeader title="Канал журнала" muted="Сюда бот отправляет выбранные события." />
      <label>
        Канал
        <Select value={value.channelId ?? ""} onChange={channelId => tab.setValue({ ...value, channelId: channelId || null })} ariaLabel="Канал журнала" options={channelOptions(channels, "Не выбран")} />
      </label>
    </article>

    <Workbench>
      {#snippet list()}
        {#each LOG_GROUPS as item (item.key)}
          {const events = $derived(logGroupEvents(item.key))}
          {const enabled = $derived(events.filter(type => categories[type]).length)}
          <button type="button" class={`workbench-item${selectedGroup === item.key ? " active" : ""}`} aria-pressed={selectedGroup === item.key} onclick={() => { selectedGroup = item.key; }}>
            <span class={`workbench-dot${enabled ? " on" : ""}`}></span>
            <span class="workbench-item-main">
              <strong>{item.title.ru}</strong>
              <small>{enabled} из {events.length}</small>
            </span>
          </button>
        {/each}
      {/snippet}
      <article class="card workbench-editor">
        <div class="workbench-editor-head">
          <div>
            <h2>{group.title.ru}</h2>
            <p class="muted">{groupEnabled} из {groupEvents.length}</p>
          </div>
          <label class="switch">
            <input type="checkbox" aria-label={`Включить группу «${group.title.ru}»`} checked={groupEnabled === groupEvents.length} onchange={toggleGroup} />
            <span></span>
          </label>
        </div>
        <ToggleList label={group.title.ru}>
          {#each groupEvents as type (type)}
            <ToggleRow label={LOG_DEFS[type].title.ru} checked={categories[type]} onChange={checked => setCategory(type, checked)} />
          {/each}
        </ToggleList>
      </article>
    </Workbench>
  </section>
{/if}
