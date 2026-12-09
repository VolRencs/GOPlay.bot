"use client";

import { CardHeader, SaveButton, SectionError, Select, ToggleRow } from "./ui.tsx";
import type { AutoroleDto } from "#contracts/roles.ts";
import { useDashboard } from "./DashboardContext.tsx";
import { useSettingsTab } from "./useSettingsTab.ts";

export function AutoroleSettings() {
  const { resources } = useDashboard();
  const { value, setValue, saved, dirty, loadError, reload, saving, saveNow } = useSettingsTab<AutoroleDto, AutoroleDto>({
    initial: { enabled: false, roleId: null },
    fromGet: data => data,
    toBody: value => value,
    loadError: "Не удалось загрузить автороль.",
    saveError: "Не удалось сохранить автороль.",
    savedMessage: "Автороль при входе сохранена.",
    settingsKey: "autorole",
  });
  if (loadError) return <SectionError message={loadError} onRetry={reload}/>;
  if (saved === null) return <p className="muted">Загрузка…</p>;
  const roles = resources?.roles ?? [];
  return (
    <section className="card settings-card">
      <CardHeader title="Автороль при входе" action={<SaveButton saving={saving} disabled={!dirty || (value.enabled && !value.roleId)} onClick={saveNow} />} />
      <ToggleRow label="Выдавать роль при входе" checked={value.enabled} onChange={enabled => setValue({ ...value, enabled })} disabled={saving}/>
      {value.enabled && (
        <label>
          Роль
          <Select
            value={value.roleId ?? ""}
            onChange={roleId => setValue({ ...value, roleId: roleId || null })}
            disabled={saving}
            ariaLabel="Роль при входе"
            placeholder="Выберите роль"
            options={[{ value: "", label: "Не выбрана" }, ...roles.map(role => ({ value: role.id, label: role.name }))]}
          />
        </label>
      )}
    </section>
  );
}
