"use client";

import { useState } from "react";
import { LOG_DEFS, LOG_GROUPS, LOG_TYPES, logGroupEvents, type LogGroupKey, type LogType } from "#lib/logging/registry.ts";
import { loggingDefaults, fromDto, type LoggingDto } from "#contracts/logging.ts";
import { useDashboard } from "./DashboardContext.tsx";
import { useSettingsTab } from "./useSettingsTab.ts";
import { CardHeader, SaveButton, SectionError, Select, ToggleRow, channelOptions } from "./ui.tsx";

export function LoggingSettings() {
  const { resources } = useDashboard();
  const { value, setValue, dirty, saved, loadError, reload, saving, saveNow } = useSettingsTab<LoggingDto, LoggingDto>({
    initial: loggingDefaults,
    fromGet: fromDto,
    toBody: dto => ({ channelId: dto.channelId, categories: { ...dto.categories } }),
    loadError: "Не удалось загрузить настройки логов.",
    saveError: "Не удалось сохранить настройки логов.",
    savedMessage: "Настройки логов сохранены.",
    settingsKey: "logging",
  });
  const [selectedGroup, setSelectedGroup] = useState<LogGroupKey>("members");
  if (loadError) return <SectionError message={loadError} onRetry={reload}/>;
  if (saved === null) return <p className="muted">Загрузка…</p>;

  const channels = resources?.channels ?? [];
  const categories = value.categories;
  const enabledCount = LOG_TYPES.filter(type => categories[type]).length;
  const groupEvents = logGroupEvents(selectedGroup);
  const groupEnabled = groupEvents.filter(type => categories[type]).length;
  const group = LOG_GROUPS.find(item => item.key === selectedGroup)!;
  const setCategory = (type: LogType, enabled: boolean) => setValue({ ...value, categories: { ...categories, [type]: enabled } });
  const toggleGroup = () => {
    const enabled = groupEnabled === 0;
    const next = { ...categories };
    for (const type of groupEvents) next[type] = enabled;
    setValue({ ...value, categories: next });
  };

  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader
          title="Журнал событий"
          note={`${enabledCount} из ${LOG_TYPES.length}`}
          action={<SaveButton saving={saving} onClick={saveNow} label="Сохранить" disabled={!dirty}/>}/>
        <label>
          Канал
          <Select value={value.channelId ?? ""} onChange={channelId => setValue({ ...value, channelId: channelId || null })} ariaLabel="Канал журнала" options={channelOptions(channels, "Не выбран")}/>
        </label>
      </article>

      <div className="workbench">
        <aside className="card workbench-list">
          {LOG_GROUPS.map(group => {
            const events = logGroupEvents(group.key);
            const enabled = events.filter(type => categories[type]).length;
            return (
              <button type="button" key={group.key} className={`workbench-item${selectedGroup === group.key ? " active" : ""}`} aria-pressed={selectedGroup === group.key} onClick={() => setSelectedGroup(group.key)}>
                <span className={`workbench-dot${enabled ? " on" : ""}`}/>
                <span className="workbench-item-main">
                  <strong>{group.title.ru}</strong>
                  <small>{enabled} из {events.length}</small>
                </span>
              </button>
            );
          })}
        </aside>

        <article className="card workbench-editor">
          <div className="workbench-editor-head">
            <div>
              <h2>{group.title.ru}</h2>
              <p className="muted">{groupEnabled} из {groupEvents.length}</p>
            </div>
            <label className="switch">
              <input type="checkbox" aria-label={`Включить группу «${group.title.ru}»`} checked={groupEnabled === groupEvents.length} onChange={toggleGroup}/>
              <span/>
            </label>
          </div>
          <div className="log-group">
            {groupEvents.map(type => (
              <ToggleRow key={type} label={LOG_DEFS[type].title.ru} checked={Boolean(categories[type])} onChange={checked => setCategory(type, checked)}/>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}
