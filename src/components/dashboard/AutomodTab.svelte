<script lang="ts">
  import { BOT_RULES, LINK_MODE_LABELS, NATIVE_RULES, PRESET_LABELS, RULE_LIST, defaultRule, defaultSettings, type AutomodGet, type AutomodSettings, type Rule, type RuleDefinition, type RuleKind } from "#lib/automod/rules.ts";
  import { punishmentLabelsM } from "#lib/labels.ts";
  import { stableJson } from "#lib/json.ts";
  import { apiJson, apiSend } from "./api.ts";
  import { useDashboard, useRegisterChanges } from "./state.svelte.ts";
  import { createApiLoad, createConfigDraft } from "./state.svelte.ts";
  import { trackSave } from "./state.svelte.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import CheckList from "./ui/CheckList.svelte";
  import Select from "./ui/Select.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import { channelOptions } from "#contracts/dashboard.ts";
  import AutomodRuleEditor from "./AutomodRuleEditor.svelte";
  import { guildEndpoint } from "#contracts/dashboard.ts";

  type AutomodDraft = { settings: AutomodSettings; rules: Record<string, Rule> };
  const emptyAutomodDraft = (): AutomodDraft => ({ settings: defaultSettings(), rules: {} });

  function markNativePending(rules: Record<string, Rule>): Record<string, Rule> {
    return Object.fromEntries(Object.entries(rules).map(([kind, rule]) => [kind, rule.engine === "discord" ? { ...rule, syncState: "pending", syncError: null } as Rule : rule]));
  }

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const resources = $derived(dash.resources);
  const draft = createConfigDraft<AutomodDraft>(emptyAutomodDraft, false, true);
  const settings = $derived(draft.value.settings);
  const rules = $derived(draft.value.rules);
  let selectedKind = $state<RuleKind>("presets");

  const setSettings = (next: AutomodSettings) => draft.setValue(current => ({ ...current, settings: next }));
  const setRules = (next: Record<string, Rule> | ((current: Record<string, Rule>) => Record<string, Rule>)) =>
    draft.setValue(current => ({ ...current, rules: typeof next === "function" ? next(current.rules) : next }));

  let saveVersion = 0;
  let activeLoadVersion = 0;
  const load = createApiLoad<AutomodGet>({
    request: signal => {
      activeLoadVersion = saveVersion;
      return apiSend<AutomodGet>(guildEndpoint(guildId, "automod"), { signal }, "Не удалось загрузить автомодерацию.");
    },
    onData: data => {
      // A poll response may arrive while the user is editing or after a save; ignore stale snapshots.
      if (draft.dirty || activeLoadVersion !== saveVersion) return;
      const next = Object.fromEntries(data.rules.map(rule => [rule.kind, rule]));
      draft.commit({ rules: next, settings: data.settings });
    },
  }, () => [guildId]);

  const ruleDirty = (kind: string, d: typeof draft) => d.saved !== null && (d.saved.rules[kind] === undefined || stableJson(d.saved.rules[kind], true) !== stableJson(d.value.rules[kind], true));
  const settingsDirty = (d: typeof draft) => d.saved !== null && stableJson(d.saved.settings, true) !== stableJson(d.value.settings, true);
  const dirty = $derived(draft.dirty);
  const needsSync = $derived(Object.values(rules).some(rule => rule.engine === "discord" && rule.syncState === "pending"));
  const hasSyncError = $derived(Object.values(rules).some(rule => rule.engine === "discord" && rule.syncState === "error"));

  $effect(() => {
    if ((!needsSync && !hasSyncError) || dirty) return;
    const timer = setInterval(load.reload, 5_000);
    return () => clearInterval(timer);
  });

  async function saveRule(kind: string): Promise<boolean> {
    if (draft.saved === null) return false;
    const current = draft.value.rules[kind] ?? defaultRule(kind as RuleKind);
    saveVersion += 1;
    const sent = await apiJson<{ unchanged?: boolean; syncState?: Rule["syncState"] }>(guildEndpoint(guildId, "automod"), "PUT", { scope: "rule", rule: current }, "Не удалось сохранить правило.");
    if (!sent.ok) { dash.fail(sent.error); return false; }
    const saved = { ...current, ...(sent.data.syncState ? { syncState: sent.data.syncState } : {}) } as Rule;
    const apply = (value: AutomodDraft): AutomodDraft => ({ ...value, rules: { ...value.rules, [kind]: saved } });
    if (stableJson(draft.value.rules[kind] ?? defaultRule(kind as RuleKind), true) === stableJson(current, true)) draft.patch(apply);
    else draft.markSaved(apply);
    load.reload();
    return true;
  }

  async function saveSettings(settingsToSave: AutomodSettings): Promise<boolean> {
    saveVersion += 1;
    const sent = await apiJson<{ unchanged?: boolean; syncState?: Rule["syncState"] }>(guildEndpoint(guildId, "automod"), "PUT", { scope: "settings", settings: settingsToSave }, "Не удалось сохранить общие настройки.");
    if (!sent.ok) { dash.fail(sent.error); return false; }
    draft.markSaved(value => ({ ...value, settings: settingsToSave }));
    if (sent.data.syncState === "pending") {
      draft.setValue(value => ({ ...value, rules: markNativePending(value.rules) }));
      draft.markSaved(value => ({ ...value, rules: markNativePending(value.rules) }));
    }
    load.reload();
    return true;
  }

  async function save(report = true): Promise<boolean> {
    if (draft.saved === null) return false;
    return trackSave((async () => {
      let ok = true;
      if (settingsDirty(draft)) ok = await saveSettings(draft.value.settings) && ok;
      for (const def of RULE_LIST) if (ruleDirty(def.kind, draft)) ok = await saveRule(def.kind) && ok;
      if (ok && report) dash.notify("Настройки автомодерации сохранены.");
      return ok;
    })());
  }

  function discard() {
    draft.reset();
  }

  useRegisterChanges("automod", () => ({ dirty, save, discard }));

  const loadError = $derived(load.error);
  const channels = $derived(resources?.channels ?? []);
  const roles = $derived(resources?.roles ?? []);
  const enabledCount = $derived(RULE_LIST.filter(def => rules[def.kind]?.enabled).length);
  const selectedRule = $derived(rules[selectedKind] ?? defaultRule(selectedKind));

  function configOf(ruleValue: Rule): Record<string, unknown> {
    return ruleValue.config as Record<string, unknown>;
  }
  function punishmentLabel(ruleValue: Rule): string {
    return ruleValue.punishment === "none" ? "без наказания" : punishmentLabelsM[ruleValue.punishment].ru.toLowerCase();
  }
  function summaryOf(ruleValue: Rule): string {
    const config = configOf(ruleValue);
    const list = (key: string) => Array.isArray(config[key]) ? (config[key] as string[]).filter(Boolean) : [];
    if (ruleValue.kind === "presets") return `Списки: ${list("presets").map(preset => PRESET_LABELS[preset as keyof typeof PRESET_LABELS].ru.toLowerCase()).join(", ")} · ${punishmentLabel(ruleValue)}`;
    if (ruleValue.kind === "keywords") return `Слов: ${list("keywords").length}, regex: ${list("regex").length} · ${punishmentLabel(ruleValue)}`;
    if (ruleValue.kind === "spam") return ruleValue.punishment === "none" ? "Блокировка и лог" : `Блокировка · ${punishmentLabel(ruleValue)}`;
    if (ruleValue.kind === "mentions") return `Лимит: ${Number(config.limit ?? 5)} · ${punishmentLabel(ruleValue)}`;
    if (ruleValue.kind === "profiles") return `Слов: ${list("keywords").length} · ${punishmentLabel(ruleValue)}`;
    if (ruleValue.kind === "flood") return `${Number(config.messages ?? 5)} сообщ. / ${Number(config.windowSeconds ?? 10)} сек · ${punishmentLabel(ruleValue)}`;
    if (ruleValue.kind === "caps") return `≥ ${Number(config.minLetters ?? 10)} букв, ${Number(config.percent ?? 70)}% заглавных · ${punishmentLabel(ruleValue)}`;
    if (ruleValue.kind === "emoji") return `> ${Number(config.maxPerMessage ?? 8)} эмодзи · ${punishmentLabel(ruleValue)}`;
    if (ruleValue.kind === "links") {
      const mode = LINK_MODE_LABELS[(config.mode ?? "block_all") as keyof typeof LINK_MODE_LABELS].ru;
      const blocksLinks = config.blockLinks !== false;
      const blocksInvites = config.blockInvites !== false;
      const what = !blocksLinks ? "Только инвайты" : !blocksInvites ? mode : `${mode} + инвайты`;
      return `${what} · ${punishmentLabel(ruleValue)}`;
    }
    if (ruleValue.kind === "channelPolicy") return `Каналов: ${list("linkOnly").length + list("mediaOnly").length} · ${punishmentLabel(ruleValue)}`;
    return `Расширений: ${list("extensions").length} · ${punishmentLabel(ruleValue)}`;
  }
</script>

{#snippet ruleRow(def: RuleDefinition, rule: Rule, active: boolean, onSelect: () => void)}
  <button type="button" class={`workbench-item${active ? " active" : ""}`} aria-pressed={active} onclick={onSelect}>
    <span class={`workbench-dot${rule.enabled ? " on" : ""}`}></span>
    <span class="workbench-item-main">
      <strong>{def.title.ru}</strong>
      <small>{summaryOf(rule)}</small>
    </span>
    {#if rule.engine === "discord" && rule.syncState === "error"}
      <StatusPill tone="pill-err" label="Ошибка синхронизации">!</StatusPill>
    {/if}
  </button>
{/snippet}

{#if draft.saved === null}
  <SettingsGate error={loadError} loaded={false} onRetry={load.reload} loading="Загрузка настроек…" />
{:else}
  <section class="panel-stack">
    {#if loadError}<p class="error-note" role="alert">⚠ {loadError}</p>{/if}
    <article class="card settings-card">
      <CardHeader
        title="Автомодерация"
        note={`${enabledCount} из ${RULE_LIST.length}${hasSyncError ? " · ошибка синхронизации" : needsSync ? " · синхронизация" : ""}`}
      />
      <div class="settings-field-grid">
        <div>
          <span class="field-label">Роли-исключения</span>
          <CheckList items={roles} selected={settings.exemptRoleIds} onChange={value => setSettings({ ...settings, exemptRoleIds: value })} label="Роли-исключения" />
        </div>
        <div>
          <span class="field-label">Каналы-исключения</span>
          <CheckList items={channels} selected={settings.exemptChannelIds} onChange={value => setSettings({ ...settings, exemptChannelIds: value })} channel label="Каналы-исключения" />
        </div>
        <label>
          Trap-канал
          <Select value={settings.trapChannelId ?? ""} onChange={value => setSettings({ ...settings, trapChannelId: value || null })} ariaLabel="Trap-канал" options={channelOptions(channels, "Не выбран")} />
        </label>
        <label>
          Канал уведомлений AutoMod
          <Select value={settings.alertChannelId ?? ""} onChange={value => setSettings({ ...settings, alertChannelId: value || null })} ariaLabel="Канал уведомлений AutoMod" options={channelOptions(channels, "Не выбран")} />
        </label>
      </div>
    </article>

    <Workbench>
      {#snippet list()}
        <span class="workbench-group-title">Discord AutoMod</span>
        {#each NATIVE_RULES as def (def.kind)}
          {@render ruleRow(def, rules[def.kind] ?? defaultRule(def.kind), selectedKind === def.kind, () => { selectedKind = def.kind; })}
        {/each}
        <span class="workbench-group-title">Фильтры бота</span>
        {#each BOT_RULES as def (def.kind)}
          {@render ruleRow(def, rules[def.kind] ?? defaultRule(def.kind), selectedKind === def.kind, () => { selectedKind = def.kind; })}
        {/each}
      {/snippet}
      <AutomodRuleEditor rule={selectedRule} {channels} onChange={rule => setRules(value => ({ ...value, [rule.kind]: rule }))} />
    </Workbench>
  </section>
{/if}
