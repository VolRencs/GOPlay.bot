<script lang="ts">
  import CardHeader from "./ui/CardHeader.svelte";
  import Select from "./ui/Select.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { createSettingsTab } from "./settingsTab.svelte.ts";
  import type { AutoroleDto } from "#contracts/roles.ts";

  const dash = useDashboard();
  const resources = $derived(dash.resources);
  const tab = createSettingsTab<AutoroleDto, AutoroleDto>({
    initial: { enabled: false, roleId: null },
    fromGet: data => data,
    toBody: value => value,
    loadError: "Не удалось загрузить автороль.",
    saveError: "Не удалось сохранить автороль.",
    savedMessage: "Автороль при входе сохранена.",
    settingsKey: "autorole",
  });
  const value = $derived(tab.value);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);
  const roles = $derived(resources?.roles ?? []);
</script>

{#if loadError || saved === null}
  <SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload} />
{:else}
  <section class="card settings-card">
    <CardHeader title="Автороль при входе" muted="Роль, которая выдаётся новым участникам автоматически." />
    <ToggleRow label="Выдавать роль при входе" checked={value.enabled} onChange={enabled => tab.setValue({ ...value, enabled })} />
    {#if value.enabled}
      <label>
        Роль
        <Select
          value={value.roleId ?? ""}
          onChange={roleId => tab.setValue({ ...value, roleId: roleId || null })}
          ariaLabel="Роль при входе"
          placeholder="Выберите роль"
          options={[{ value: "", label: "Не выбрана" }, ...roles.map(role => ({ value: role.id, label: role.name }))]}
        />
      </label>
    {/if}
  </section>
{/if}
