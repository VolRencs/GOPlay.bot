"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import type { Channel } from "./types.ts";
import { clampUserLimit } from "#lib/tempchannels.ts";
import { defaultTempConfig, type TempChannelConfigDto, type TempPresetDto, type TempchannelsDto } from "#contracts/tempchannels.ts";
import { CardHeader, CheckList, SectionError, confirmAction, confirmDiscard, NumberField, SaveButton, Select, ToggleRow } from "./ui.tsx";
import { useDashboard } from "./DashboardContext.tsx";
import { useSettingsTab } from "./useSettingsTab.ts";

function TempChannelConfigForm({ categories, value, onChange }: { categories: Channel[]; value: TempChannelConfigDto; onChange: (value: TempChannelConfigDto) => void }) {
  return (
    <>
      <label>Категория создания<Select value={value.categoryId ?? ""} onChange={v => onChange({ ...value, categoryId: v || null })} ariaLabel="Категория создания"
        options={[{ value: "", label: "Без категории" }, ...categories.map(c => ({ value: c.id, label: c.name }))]}/></label>
      <label>Шаблон названия<input value={value.nameTemplate} maxLength={100} onChange={e => onChange({ ...value, nameTemplate: e.target.value })}/></label>
      <p className="hint">Переменные: <code>{"{username}"}</code>, <code>{"{displayName}"}</code>, <code>{"{user}"}</code>.</p>
      <NumberField label="Лимит участников" hint="(0 — без лимита)" min={0} max={99} value={value.userLimit} onChange={userLimit => onChange({ ...value, userLimit: clampUserLimit(userLimit || 0) })}/>
      <ToggleRow label="Владелец может переименовывать канал" checked={value.canRename} onChange={canRename => onChange({ ...value, canRename })}/>
      <ToggleRow label="Владелец может управлять доступом и передавать владение" checked={value.canManageAccess} onChange={canManageAccess => onChange({ ...value, canManageAccess })}/>
      <ToggleRow label="Владелец может закрывать и открывать канал" checked={value.canClose} onChange={canClose => onChange({ ...value, canClose })}/>
    </>
  );
}

const channelLabel = (count: number) => count === 1 ? "1 канал" : count >= 2 && count <= 4 ? `${count} канала` : `${count} каналов`;

export function TemporaryChannelsSettings() {
  const { resources } = useDashboard();
  const { value, setValue: onChange, dirty, saved, loadError, reload, saving, saveNow } = useSettingsTab<TempchannelsDto, TempchannelsDto>({
    initial: { presets: [] },
    fromGet: data => ({ presets: data.presets }),
    toBody: value => ({ presets: value.presets }),
    afterSave: (_value, data) => ({ presets: (data as TempchannelsDto).presets }),
    loadError: "Не удалось загрузить временные каналы.",
    saveError: "Не удалось сохранить временные каналы.",
    savedMessage: "Настройки временных каналов сохранены.",
    settingsKey: "tempchannels",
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
  if (loadError) return <SectionError message={loadError} onRetry={reload}/>;
  if (saved === null) return <p className="muted">Загрузка…</p>;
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
    if (!(await confirmAction(`Удалить шаблон «${preset.name || "без названия"}» из настроек? Действие применится после сохранения.`, "Удалить"))) return;
    onChange({ ...value, presets: value.presets.filter(p => p.id !== preset.id) });
    if (editingId === preset.id) setEditingId(null);
  };

  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader title="Временные каналы" note={`${value.presets.length} шаблонов`}
          action={<SaveButton saving={saving} disabled={!dirty} onClick={saveNow}/>}/>
      </article>
      <div className="workbench">
        <aside className="card workbench-list">
          <div className="workbench-side-head">
            <span className="field-label">Шаблоны</span>
            <button type="button" className="btn secondary small" onClick={() => void newPreset()}>Новый</button>
          </div>
          {value.presets.length ? value.presets.map(preset => {
            const active = preset.id === editingId;
            return (
              <button type="button" key={preset.id} className={`workbench-item${active ? " active" : ""}`} aria-pressed={active} onClick={() => void editPreset(preset)}>
                <span className="workbench-item-main">
                  <strong>{preset.name || "Без названия"}</strong>
                  <small>{preset.triggerChannelIds.length ? `${channelLabel(preset.triggerChannelIds.length)} · ${preset.config.nameTemplate}` : "Каналы не выбраны"}</small>
                </span>
              </button>
            );
          }) : <p className="muted">Шаблонов пока нет.</p>}
        </aside>
        <article className="card workbench-editor">
          {editing ? (
            <>
              <div className="workbench-editor-head">
                <h2>Шаблон «{editing.name || "без названия"}»</h2>
                <button type="button" className="btn danger small icon-only" onClick={() => void removePreset(editing)} aria-label={`Удалить ${editing.name || "шаблон"}`}><Trash2 size={15}/></button>
              </div>
              <div className="workbench-editor-body is-simple">
                <div className="rule-config">
                  <label>Название шаблона<input value={editing.name} maxLength={100} onChange={e => update({ name: e.target.value })}/></label>
                  <div>
                    <span className="field-label">Голосовые каналы-триггеры</span>
                    <CheckList channel items={voiceChannels} selected={editing.triggerChannelIds} onChange={ids => update({ triggerChannelIds: ids })} label={`Каналы-триггеры шаблона «${editing.name || "без названия"}»`}/>
                    <span className="hint">Можно выбрать несколько. При входе в любой из них будет создан временный канал.</span>
                  </div>
                  <TempChannelConfigForm categories={categories} value={editing.config} onChange={config => update({ config })}/>
                </div>
              </div>
            </>
          ) : <p className="muted">Выберите шаблон слева или создайте новый.</p>}
        </article>
      </div>
    </section>
  );
}
