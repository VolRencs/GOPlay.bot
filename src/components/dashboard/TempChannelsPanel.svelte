<script lang="ts">
  import { Trash2 } from "@lucide/svelte";
  import { defaultTempConfig, type TempPresetDto, type TempchannelsDto } from "#contracts/tempchannels.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import CheckList from "./ui/CheckList.svelte";
  import NumberField from "./ui/NumberField.svelte";
  import Select from "./ui/Select.svelte";
  import ToggleList from "./ui/ToggleList.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import WorkbenchEditorBody from "./ui/WorkbenchEditorBody.svelte";
  import WorkbenchSideHead from "./ui/WorkbenchSideHead.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { confirmAction, confirmDiscard } from "./ui/confirm.svelte.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { createSettingsTab } from "./settingsTab.svelte.ts";

  const plural = new Intl.PluralRules("ru-RU");
  const pluralLabel = (count: number, one: string, few: string, many: string) => {
    const form = plural.select(count);
    return `${count} ${form === "one" ? one : form === "few" ? few : many}`;
  };

  const dash = useDashboard();
  const resources = $derived(dash.resources);
  const tab = createSettingsTab<TempchannelsDto, TempchannelsDto>({
    initial: { presets: [] },
    fromGet: data => ({ presets: data.presets }),
    toBody: value => ({ presets: value.presets }),
    afterSave: (_value, data) => ({ presets: (data as TempchannelsDto).presets }),
    loadError: "Не удалось загрузить временные каналы.",
    saveError: "Не удалось сохранить временные каналы.",
    savedMessage: "Настройки временных каналов сохранены.",
    settingsKey: "tempchannels",
    sortArrays: true,
  });
  let editingId = $state<number | null>(null);
  let editingName = "";
  let editingIndex = -1;
  const value = $derived(tab.value);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);
  const dirty = $derived(tab.dirty);

  $effect(() => {
    if (editingId === null) return;
    const presets = tab.value.presets;
    const index = presets.findIndex(preset => preset.id === editingId);
    if (index >= 0) { editingIndex = index; return; }
    const next = presets[editingIndex] ?? presets.find(preset => preset.name === editingName);
    const nextId = next ? next.id : null;
    if (nextId !== editingId) editingId = nextId;
  });

  const voiceChannels = $derived(resources?.voiceChannels ?? []);
  const categories = $derived(resources?.categories ?? []);
  const editing = $derived(value.presets.find(p => p.id === editingId) ?? null);

  const update = (change: Partial<TempPresetDto>) => {
    if (change.name !== undefined) editingName = change.name;
    tab.setValue({ ...value, presets: value.presets.map(p => p.id === editingId ? { ...p, ...change } : p) });
  };
  const editPreset = async (preset: TempPresetDto) => {
    if (!(await confirmDiscard(dirty))) return;
    editingName = preset.name;
    editingIndex = value.presets.findIndex(item => item.id === preset.id);
    editingId = preset.id;
  };
  const newPreset = async () => {
    if (!(await confirmDiscard(dirty))) return;
    const id = Math.min(0, ...value.presets.map(p => p.id)) - 1;
    editingName = "";
    editingIndex = value.presets.length;
    tab.setValue({ ...value, presets: [...value.presets, { id, name: "", triggerChannelIds: [], config: { ...defaultTempConfig } }] });
    editingId = id;
  };
  const removePreset = async (preset: TempPresetDto) => {
    if (!(await confirmAction(`Удалить шаблон «${preset.name || "без названия"}» из настроек? Действие применится после сохранения.`, "Удалить", "danger"))) return;
    tab.setValue({ ...value, presets: value.presets.filter(p => p.id !== preset.id) });
    if (editingId === preset.id) editingId = null;
  };
</script>

{#if loadError || saved === null}
  <SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload} />
{:else}
  <section class="panel-stack">
    <article class="card settings-card">
      <CardHeader title="Шаблоны временных каналов" note={pluralLabel(value.presets.length, "шаблон", "шаблона", "шаблонов")} muted="Комнаты создаются, когда участник заходит в канал-триггер." />
    </article>
    <Workbench>
      {#snippet list()}
        <WorkbenchSideHead label="Шаблоны">
          {#snippet action()}
            <button type="button" class="btn secondary small" onclick={() => void newPreset()}>Новый</button>
          {/snippet}
        </WorkbenchSideHead>
        {#if value.presets.length}
          {#each value.presets as preset (preset.id)}
            {const active = $derived(preset.id === editingId)}
            <button type="button" class={`workbench-item${active ? " active" : ""}`} aria-pressed={active} onclick={() => void editPreset(preset)}>
              <span class="workbench-item-main">
                <strong>{preset.name || "Без названия"}</strong>
                <small>{preset.triggerChannelIds.length ? `${pluralLabel(preset.triggerChannelIds.length, "канал", "канала", "каналов")} · ${preset.config.nameTemplate}` : "Каналы не выбраны"}</small>
              </span>
            </button>
          {/each}
        {:else}
          <p class="muted">Шаблонов пока нет.</p>
        {/if}
      {/snippet}
      <article class="card workbench-editor">
        {#if editing}
          <div class="workbench-editor-head">
            <h2>Шаблон «{editing.name || "без названия"}»</h2>
            <button type="button" class="btn danger small icon-only" onclick={() => void removePreset(editing)} aria-label={`Удалить ${editing.name || "шаблон"}`}><Trash2 size={15} /></button>
          </div>
          <WorkbenchEditorBody>
            <div class="settings-stack field-wide">
              <div class="settings-field-grid">
                <label>Название шаблона<input value={editing.name} maxlength={100} oninput={e => update({ name: e.currentTarget.value })} /></label>
                <label>
                  Категория создания
                  <Select
                    value={editing.config.categoryId ?? ""}
                    onChange={categoryId => update({ config: { ...editing.config, categoryId: categoryId || null } })}
                    ariaLabel="Категория создания"
                    options={[{ value: "", label: "Без категории" }, ...categories.map(c => ({ value: c.id, label: c.name }))]}
                  />
                </label>
                <label>Шаблон названия<input value={editing.config.nameTemplate} maxlength={100} oninput={e => update({ config: { ...editing.config, nameTemplate: e.currentTarget.value } })} /></label>
                <NumberField label="Лимит участников" hint="(0 — без лимита)" min={0} max={99} value={editing.config.userLimit} onChange={userLimit => update({ config: { ...editing.config, userLimit: Math.trunc(userLimit) } })} />
              </div>
              <p class="hint">Переменные: <code>{"{username}"}</code>, <code>{"{displayName}"}</code>, <code>{"{user}"}</code>.</p>

              <div>
                <span class="field-label">Голосовые каналы-триггеры</span>
                <CheckList channel items={voiceChannels} selected={editing.triggerChannelIds} onChange={ids => update({ triggerChannelIds: ids })} label={`Каналы-триггеры шаблона «${editing.name || "без названия"}»`} />
                <p class="hint">Можно выбрать несколько. При входе в любой из них будет создан временный канал.</p>
              </div>

              <div>
                <span class="field-label">Права владельца</span>
                <ToggleList label="Права владельца">
                  <ToggleRow label="Владелец может переименовывать канал" checked={editing.config.canRename} onChange={canRename => update({ config: { ...editing.config, canRename } })} />
                  <ToggleRow label="Владелец может управлять доступом и передавать владение" checked={editing.config.canManageAccess} onChange={canManageAccess => update({ config: { ...editing.config, canManageAccess } })} />
                  <ToggleRow label="Владелец может закрывать и открывать канал" checked={editing.config.canClose} onChange={canClose => update({ config: { ...editing.config, canClose } })} />
                </ToggleList>
              </div>
            </div>
          </WorkbenchEditorBody>
        {:else}
          <p class="muted">Выберите шаблон слева или создайте новый.</p>
        {/if}
      </article>
    </Workbench>
  </section>
{/if}
