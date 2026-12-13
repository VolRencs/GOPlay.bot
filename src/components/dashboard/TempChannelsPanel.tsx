"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { defaultTempConfig, type TempPresetDto, type TempchannelsDto } from "#contracts/tempchannels.ts";
import { CardHeader, CheckList, confirmAction, confirmDiscard, NumberField, Select, ToggleList, ToggleRow, Workbench, WorkbenchEditorBody, WorkbenchSideHead, settingsGate } from "./ui.tsx";
import { useDashboard } from "./DashboardContext.tsx";
import { useSettingsTab } from "./useSettingsTab.ts";

const plural = new Intl.PluralRules("ru-RU");
const channelLabel = (count: number) => {
  const form = plural.select(count);
  return `${count} ${form === "one" ? "канал" : form === "few" ? "канала" : "каналов"}`;
};
const presetLabel = (count: number) => {
  const form = plural.select(count);
  return `${count} ${form === "one" ? "шаблон" : form === "few" ? "шаблона" : "шаблонов"}`;
};

export function TemporaryChannelsSettings() {
  const { resources } = useDashboard();
  const { value, setValue: onChange, dirty, saved, loadError, reload, saving } = useSettingsTab<TempchannelsDto, TempchannelsDto>({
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
  const [editingId, setEditingId] = useState<number | null>(null);
  const editingNameRef = useRef("");
  const editingIndexRef = useRef(-1);
  useEffect(() => {
    if (editingId === null) return;
    const index = value.presets.findIndex(preset => preset.id === editingId);
    if (index >= 0) { editingIndexRef.current = index; return; }
    const next = value.presets[editingIndexRef.current] ?? value.presets.find(preset => preset.name === editingNameRef.current);
    setEditingId(next ? next.id : null);
  }, [value.presets, editingId]);
  if (loadError || saved === null) return settingsGate(loadError, saved !== null, reload);
  const voiceChannels = resources?.voiceChannels ?? [];
  const categories = resources?.categories ?? [];
  const editing = value.presets.find(p => p.id === editingId) ?? null;

  const update = (change: Partial<TempPresetDto>) => {
    if (change.name !== undefined) editingNameRef.current = change.name;
    onChange({ ...value, presets: value.presets.map(p => p.id === editingId ? { ...p, ...change } : p) });
  };
  const editPreset = async (preset: TempPresetDto) => {
    if (!(await confirmDiscard(dirty))) return;
    editingNameRef.current = preset.name;
    editingIndexRef.current = value.presets.findIndex(item => item.id === preset.id);
    setEditingId(preset.id);
  };
  const newPreset = async () => {
    if (!(await confirmDiscard(dirty))) return;
    const id = Math.min(0, ...value.presets.map(p => p.id)) - 1;
    editingNameRef.current = "";
    editingIndexRef.current = value.presets.length;
    onChange({ ...value, presets: [...value.presets, { id, name: "", triggerChannelIds: [], config: { ...defaultTempConfig } }] });
    setEditingId(id);
  };
  const removePreset = async (preset: TempPresetDto) => {
    if (!(await confirmAction(`Удалить шаблон «${preset.name || "без названия"}» из настроек? Действие применится после сохранения.`, "Удалить", "danger"))) return;
    onChange({ ...value, presets: value.presets.filter(p => p.id !== preset.id) });
    if (editingId === preset.id) setEditingId(null);
  };

  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader title="Шаблоны временных каналов" note={presetLabel(value.presets.length)} muted="Комнаты создаются, когда участник заходит в канал-триггер."/>
      </article>
      <Workbench list={<>
        <WorkbenchSideHead label="Шаблоны" action={<button type="button" className="btn secondary small" disabled={saving} onClick={() => void newPreset()}>Новый</button>}/>
        {value.presets.length ? value.presets.map(preset => {
            const active = preset.id === editingId;
            return (
              <button type="button" key={preset.id} className={`workbench-item${active ? " active" : ""}`} aria-pressed={active} disabled={saving} onClick={() => void editPreset(preset)}>
                <span className="workbench-item-main">
                  <strong>{preset.name || "Без названия"}</strong>
                  <small>{preset.triggerChannelIds.length ? `${channelLabel(preset.triggerChannelIds.length)} · ${preset.config.nameTemplate}` : "Каналы не выбраны"}</small>
                </span>
              </button>
            );
          }) : <p className="muted">Шаблонов пока нет.</p>}
      </>}>
        <article className="card workbench-editor">
          {editing ? (
            <>
              <div className="workbench-editor-head">
                <h2>Шаблон «{editing.name || "без названия"}»</h2>
                <button type="button" className="btn danger small icon-only" disabled={saving} onClick={() => void removePreset(editing)} aria-label={`Удалить ${editing.name || "шаблон"}`}><Trash2 size={15}/></button>
              </div>
              <WorkbenchEditorBody>
                <div className="settings-stack field-wide">
                  <div className="settings-field-grid">
                    <label>Название шаблона<input value={editing.name} maxLength={100} onChange={e => update({ name: e.target.value })}/></label>
                    <label>Категория создания<Select value={editing.config.categoryId ?? ""} onChange={categoryId => update({ config: { ...editing.config, categoryId: categoryId || null } })} ariaLabel="Категория создания"
                      options={[{ value: "", label: "Без категории" }, ...categories.map(c => ({ value: c.id, label: c.name }))]}/></label>
                    <label>Шаблон названия<input value={editing.config.nameTemplate} maxLength={100} onChange={e => update({ config: { ...editing.config, nameTemplate: e.target.value } })}/></label>
                    <NumberField label="Лимит участников" hint="(0 — без лимита)" min={0} max={99} value={editing.config.userLimit} onChange={userLimit => update({ config: { ...editing.config, userLimit: Math.trunc(userLimit) } })}/>
                  </div>
                  <p className="hint">Переменные: <code>{"{username}"}</code>, <code>{"{displayName}"}</code>, <code>{"{user}"}</code>.</p>

                  <div>
                    <span className="field-label">Голосовые каналы-триггеры</span>
                    <CheckList channel items={voiceChannels} selected={editing.triggerChannelIds} onChange={ids => update({ triggerChannelIds: ids })} label={`Каналы-триггеры шаблона «${editing.name || "без названия"}»`}/>
                    <p className="hint">Можно выбрать несколько. При входе в любой из них будет создан временный канал.</p>
                  </div>

                  <div>
                    <span className="field-label">Права владельца</span>
                    <ToggleList label="Права владельца">
                      <ToggleRow label="Владелец может переименовывать канал" checked={editing.config.canRename} onChange={canRename => update({ config: { ...editing.config, canRename } })}/>
                      <ToggleRow label="Владелец может управлять доступом и передавать владение" checked={editing.config.canManageAccess} onChange={canManageAccess => update({ config: { ...editing.config, canManageAccess } })}/>
                      <ToggleRow label="Владелец может закрывать и открывать канал" checked={editing.config.canClose} onChange={canClose => update({ config: { ...editing.config, canClose } })}/>
                    </ToggleList>
                  </div>
                </div>
              </WorkbenchEditorBody>
            </>
          ) : <p className="muted">Выберите шаблон слева или создайте новый.</p>}
        </article>
      </Workbench>
    </section>
  );
}
