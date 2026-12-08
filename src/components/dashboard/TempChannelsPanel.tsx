"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import type { Channel } from "./types.ts";
import { clampUserLimit } from "#lib/tempchannels.ts";
import { defaultTempConfig, type TempChannelConfigDto, type TempPresetDto, type TempchannelsDto } from "#contracts/tempchannels.ts";
import { CardHeader, CheckList, SectionError, confirmAction, NumberField, SaveButton, Select, TemplateLibrary, TemplateRow } from "./ui.tsx";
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
      <label className="check-row"><input type="checkbox" checked={value.canRename} onChange={e => onChange({ ...value, canRename: e.target.checked })}/> Владелец может переименовывать канал</label>
      <label className="check-row"><input type="checkbox" checked={value.canManageAccess} onChange={e => onChange({ ...value, canManageAccess: e.target.checked })}/> Владелец может управлять доступом и передавать владение</label>
      <label className="check-row"><input type="checkbox" checked={value.canClose} onChange={e => onChange({ ...value, canClose: e.target.checked })}/> Владелец может закрывать и открывать канал</label>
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
  const editPreset = (preset: TempPresetDto) => {
    editingNameRef.current = preset.name;
    editingIndexRef.current = value.presets.findIndex(item => item.id === preset.id);
    setEditingId(preset.id);
  };
  const newPreset = () => {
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
      <TemplateLibrary
        items={value.presets}
        title="Сохранённые шаблоны"
        description="Каждый шаблон — свой набор каналов-триггеров и настроек. Сохранённый шаблон можно изменить позже, а новый — создать в любой момент."
        empty="Сохранённых шаблонов пока нет."
      >
        {preset => (
          <TemplateRow key={preset.id} actions={<>
            <button type="button" className="btn secondary" onClick={() => editPreset(preset)}>Изменить</button>
            <button type="button" className="btn danger" onClick={() => void removePreset(preset)} aria-label={`Удалить ${preset.name || "шаблон"}`}><Trash2 size={16}/>Удалить</button>
          </>}>
            <strong>{preset.name || "Без названия"}</strong>
            <p className="muted">{preset.triggerChannelIds.length ? `${channelLabel(preset.triggerChannelIds.length)} · ${preset.config.nameTemplate}` : "Каналы не выбраны"}</p>
          </TemplateRow>
        )}
      </TemplateLibrary>
      <article className="card settings-card">
        <CardHeader title={editing ? `Шаблон «${editing.name || "без названия"}»` : "Новый шаблон"}
          muted="Выберите каналы-триггеры и настройте их, затем сохраните — шаблон появится в списке выше."
          action={<div className="template-actions">
            <button type="button" className="btn secondary" onClick={newPreset}>Новый шаблон</button>
            {(editing || dirty) && (
              <SaveButton saving={saving} onClick={saveNow} label="Сохранить настройки"/>
            )}
          </div>}/>
        {editing ? (
          <>
            <label>Название шаблона<input value={editing.name} maxLength={100} onChange={e => update({ name: e.target.value })}/></label>
            <div>
              <span className="field-label">Голосовые каналы-триггеры</span>
              <CheckList channel items={voiceChannels} selected={editing.triggerChannelIds} onChange={ids => update({ triggerChannelIds: ids })} label={`Каналы-триггеры шаблона «${editing.name || "без названия"}»`}/>
              <span className="hint">Можно выбрать несколько. При входе в любой из них будет создан временный канал.</span>
            </div>
            <TempChannelConfigForm categories={categories} value={editing.config} onChange={config => update({ config })}/>
          </>
        ) : (
          <p className="muted">Нажмите «Новый шаблон», чтобы выбрать каналы и настроить их, или «Изменить» у сохранённого шаблона выше.</p>
        )}
      </article>
    </section>
  );
}
