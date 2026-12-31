<script lang="ts">
  import { LOG_DEFS, LOG_GROUPS, logGroupEvents, type LogGroupKey, type LogType } from "#contracts/logging.ts";
  import { useDashboard, createSettingsTab } from "./state.svelte.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import Select from "./ui/Select.svelte";
  import ToggleList from "./ui/ToggleList.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { channelOptions } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const resources = $derived(dash.resources);
  const tab = createSettingsTab("logging");
  let selectedGroup = $state<LogGroupKey>("members");
  const value = $derived(tab.value);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);
  const channels = $derived(resources?.channels ?? []);
  const categories = $derived(value.categories);
  const groups = $derived(LOG_GROUPS.map(item => {
    const events = logGroupEvents(item.key);
    return { ...item, events, enabled: events.filter(type => categories[type]).length };
  }));
  const group = $derived(groups.find(item => item.key === selectedGroup)!);

  const setCategory = (type: LogType, enabled: boolean) => tab.setValue({ ...value, categories: { ...categories, [type]: enabled } });
  const toggleGroup = (enabled: boolean) => {
    const next = { ...categories };
    for (const type of group.events) next[type] = enabled;
    tab.setValue({ ...value, categories: next });
  };
</script>

<SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload}>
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
        {#each groups as item (item.key)}
          <button type="button" class={`workbench-item${selectedGroup === item.key ? " active" : ""}`} aria-pressed={selectedGroup === item.key} onclick={() => { selectedGroup = item.key; }}>
            <span class={`workbench-dot${item.enabled ? " on" : ""}`}></span>
            <span class="workbench-item-main">
              <strong>{item.title.ru}</strong>
              <small>{item.enabled} из {item.events.length}</small>
            </span>
          </button>
        {/each}
      {/snippet}
      <article class="card workbench-editor">
        <div class="workbench-editor-head">
          <div>
            <h2>{group.title.ru}</h2>
            <p class="muted">{group.enabled} из {group.events.length}</p>
          </div>
          <ToggleRow label={`Включить группу «${group.title.ru}»`} checked={group.enabled === group.events.length} onChange={toggleGroup} hideLabel />
        </div>
        <ToggleList label={group.title.ru}>
          {#each group.events as type (type)}
            <ToggleRow label={LOG_DEFS[type].title.ru} checked={categories[type]} onChange={checked => setCategory(type, checked)} />
          {/each}
        </ToggleList>
      </article>
    </Workbench>
  </section>
</SettingsGate>
