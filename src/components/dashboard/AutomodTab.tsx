"use client";

import { useEffect, useRef, useState } from "react";
import { BOT_RULES, LINK_MODE_LABELS, NATIVE_RULES, PRESETS, PRESET_LABELS, PUNISHMENTS, RULES, RULE_LIST, defaultRule, defaultSettings, type AutomodGet, type AutomodSettings, type FieldSpec, type Punishment, type Rule, type RuleDefinition, type RuleKind } from "#lib/automod/rules.ts";
import { punishmentLabelsM } from "#lib/labels.ts";
import { STARTER_WORDS } from "#lib/automod/starter-words.ts";
import { MAX_TIMEOUT_SECONDS } from "#lib/constants.ts";
import { stableJson } from "#lib/json.ts";
import { apiJson, apiSend } from "./api.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.tsx";
import { trackSave, useApiLoad, useConfigDraft } from "./hooks.ts";
import type { Channel } from "./types.ts";
import { CardHeader, CheckList, NumberField, SaveButton, Select, StatusPill, ToggleRow, channelOptions, useAsyncAction, Workbench, settingsGate } from "./ui.tsx";
import { guildEndpoint } from "#contracts/dashboard.ts";

type AutomodDraft = { settings: AutomodSettings; rules: Record<string, Rule> };
type AutomodDraftState = { value: AutomodDraft; saved: AutomodDraft | null };
const emptyAutomodDraft = (): AutomodDraft => ({ settings: defaultSettings(), rules: {} });

function configOf(rule: Rule): Record<string, unknown> {
  return rule.config as Record<string, unknown>;
}

function updateConfig(rule: Rule, key: string, value: unknown): Rule {
  return { ...rule, config: { ...configOf(rule), [key]: value } } as Rule;
}

function markNativePending(rules: Record<string, Rule>): Record<string, Rule> {
  return Object.fromEntries(Object.entries(rules).map(([kind, rule]) => [kind, rule.engine === "discord" ? { ...rule, syncState: "pending", syncError: null } as Rule : rule]));
}

function punishmentLabel(rule: Rule): string {
  return rule.punishment === "none" ? "без наказания" : punishmentLabelsM[rule.punishment].ru.toLowerCase();
}

function summaryOf(rule: Rule): string {
  const config = configOf(rule);
  const list = (key: string) => Array.isArray(config[key]) ? (config[key] as string[]).filter(Boolean) : [];
  if (rule.kind === "presets") return `Списки: ${list("presets").map(preset => PRESET_LABELS[preset as keyof typeof PRESET_LABELS].ru.toLowerCase()).join(", ")} · ${punishmentLabel(rule)}`;
  if (rule.kind === "keywords") return `Слов: ${list("keywords").length}, regex: ${list("regex").length} · ${punishmentLabel(rule)}`;
  if (rule.kind === "spam") return rule.punishment === "none" ? "Блокировка и лог" : `Блокировка · ${punishmentLabel(rule)}`;
  if (rule.kind === "mentions") return `Лимит: ${Number(config.limit ?? 5)} · ${punishmentLabel(rule)}`;
  if (rule.kind === "profiles") return `Слов: ${list("keywords").length} · ${punishmentLabel(rule)}`;
  if (rule.kind === "flood") return `${Number(config.messages ?? 5)} сообщ. / ${Number(config.windowSeconds ?? 10)} сек · ${punishmentLabel(rule)}`;
  if (rule.kind === "caps") return `≥ ${Number(config.minLetters ?? 10)} букв, ${Number(config.percent ?? 70)}% заглавных · ${punishmentLabel(rule)}`;
  if (rule.kind === "emoji") return `> ${Number(config.maxPerMessage ?? 8)} эмодзи · ${punishmentLabel(rule)}`;
  if (rule.kind === "links") {
    const mode = LINK_MODE_LABELS[(config.mode ?? "block_all") as keyof typeof LINK_MODE_LABELS].ru;
    const blocksLinks = config.blockLinks !== false;
    const blocksInvites = config.blockInvites !== false;
    const what = !blocksLinks ? "Только инвайты" : !blocksInvites ? mode : `${mode} + инвайты`;
    return `${what} · ${punishmentLabel(rule)}`;
  }
  if (rule.kind === "channelPolicy") return `Каналов: ${list("linkOnly").length + list("mediaOnly").length} · ${punishmentLabel(rule)}`;
  return `Расширений: ${list("extensions").length} · ${punishmentLabel(rule)}`;
}

function SyncBadge({ rule }: { rule: Rule }) {
  if (rule.engine !== "discord") return null;
  if (rule.syncState === "error") return <StatusPill tone="pill-err">Ошибка</StatusPill>;
  if (rule.syncState === "pending") return <StatusPill tone="pill-info">Синхронизация</StatusPill>;
  return <StatusPill tone="pill-ok">Готово</StatusPill>;
}

function Field({ spec, value, channels, onChange }: { spec: FieldSpec; value: unknown; channels: Channel[]; onChange: (value: unknown) => void }) {
  if (spec.type === "int") {
    return <NumberField label={<>{spec.label.ru}{spec.suffix ? <span className="muted"> ({spec.suffix})</span> : null}</>} min={spec.min} max={spec.max} value={Number(value ?? spec.default)} onChange={onChange}/>;
  }
  if (spec.type === "toggle") {
    return <ToggleRow label={spec.label.ru} checked={Boolean(value ?? spec.default)} onChange={onChange}/>;
  }
  if (spec.type === "enum") {
    return (
      <label>
        {spec.label.ru}
        <Select value={String(value ?? spec.default)} onChange={onChange} ariaLabel={spec.label.ru} options={spec.values.map(option => ({ value: option, label: spec.labels[option]?.ru ?? option }))}/>
      </label>
    );
  }
  if (spec.type === "presetList") {
    const selected = Array.isArray(value) ? value as string[] : spec.default;
    return (
      <div className="choice-field field-wide">
        <span className="field-label">{spec.label.ru}</span>
        {PRESETS.map(preset => (
          <label className="check-row" key={preset}>
            <input type="checkbox" checked={selected.includes(preset)} onChange={event => onChange(event.currentTarget.checked ? [...selected, preset] : selected.filter(item => item !== preset))}/>
            {PRESET_LABELS[preset].ru}
          </label>
        ))}
      </div>
    );
  }
  if (spec.type === "channelList") {
    return (
      <div className="choice-field field-wide">
        <span className="field-label">{spec.label.ru}</span>
        <CheckList items={channels} selected={Array.isArray(value) ? value as string[] : spec.default} channel onChange={onChange} label={spec.label.ru}/>
      </div>
    );
  }
  const list = Array.isArray(value) ? value as string[] : spec.default;
  return (
    <label className="field-wide">
      {spec.label.ru}
      <textarea rows={2} value={list.join("\n")} placeholder={spec.placeholder} onChange={event => onChange(event.currentTarget.value.split("\n"))}/>
      <span className="hint">{list.filter(Boolean).length}/{spec.maxItems}</span>
    </label>
  );
}

function RuleRow({ def, rule, active, onSelect }: { def: RuleDefinition; rule: Rule; active: boolean; onSelect: () => void }) {
  return (
    <button type="button" className={`workbench-item${active ? " active" : ""}`} aria-pressed={active} onClick={onSelect}>
      <span className={`workbench-dot${rule.enabled ? " on" : ""}`}/>
      <span className="workbench-item-main">
        <strong>{def.title.ru}</strong>
        <small>{summaryOf(rule)}</small>
      </span>
      {rule.engine === "discord" && rule.syncState === "error" && <span className="pill pill-err">!</span>}
    </button>
  );
}

function RuleEditor({ rule, channels, onChange }: { rule: Rule; channels: Channel[]; onChange: (rule: Rule) => void }) {
  const def = RULES[rule.kind];
  const config = configOf(rule);
  const setConfig = (key: string, value: unknown) => onChange(updateConfig(rule, key, value));
  const addStarter = (lang: "ru" | "en") => {
    const current = Array.isArray(config.keywords) ? config.keywords as string[] : [];
    setConfig("keywords", [...new Set([...current.filter(Boolean), ...STARTER_WORDS[lang]])]);
  };
  return (
    <article className="card workbench-editor">
      <div className="workbench-editor-head">
        <div>
          <h2>{def.title.ru}</h2>
        </div>
        <div className="rule-head-actions">
          <SyncBadge rule={rule}/>
          <label className="switch">
            <input type="checkbox" aria-label={`Включить правило «${def.title.ru}»`} checked={rule.enabled} onChange={event => onChange({ ...rule, enabled: event.currentTarget.checked })}/>
            <span/>
          </label>
        </div>
      </div>
      <div className={`workbench-editor-body${def.fields.length === 0 ? " is-simple" : ""}`}>
        {def.fields.length > 0 && (
          <div className="rule-config">
            {def.fields.filter(field => !field.showWhen || field.showWhen(config)).map(field => <Field key={field.key} spec={field} value={config[field.key]} channels={channels} onChange={value => setConfig(field.key, value)}/>)}
            {(rule.kind === "keywords" || rule.kind === "profiles") && (
              <div className="row-actions field-wide">
                <button type="button" className="btn secondary small" onClick={() => addStarter("ru")}>Добавить RU-список</button>
                <button type="button" className="btn secondary small" onClick={() => addStarter("en")}>Добавить EN-список</button>
              </div>
            )}
          </div>
        )}
        <aside className="punishment-box">
          <span className="field-label">Наказание</span>
          <label>
            Действие
            <Select value={rule.punishment} onChange={value => onChange({ ...rule, punishment: value as Punishment, escalation: value === "timeout" ? rule.escalation : false })} ariaLabel="Наказание" options={PUNISHMENTS.map(value => ({ value, label: punishmentLabelsM[value].ru }))}/>
          </label>
          {rule.punishment === "timeout" && (
            <NumberField label="Тайм-аут, минут" min={1} max={Math.floor(MAX_TIMEOUT_SECONDS / 60)} value={Math.max(1, Math.round(rule.timeoutSeconds / 60))} onChange={minutes => onChange({ ...rule, timeoutSeconds: Math.min(MAX_TIMEOUT_SECONDS, Math.max(1, minutes) * 60) })}/>
          )}
          {rule.punishment === "timeout" && (
            <ToggleRow label="Усиливать при повторах" checked={rule.escalation} onChange={escalation => onChange({ ...rule, escalation })}/>
          )}
        </aside>
      </div>
      {rule.kind === "mentions" && <p className="hint">Встроенное правило Discord Mention Spam не изменяется ботом. Бот создаёт отдельное правило; если Discord не разрешит второй слот, покажет ошибку синхронизации.</p>}
      {rule.engine === "discord" && rule.syncState === "error" && rule.syncError && <p className="hint">{rule.syncError}</p>}
    </article>
  );
}

export function AutomodTab() {
  const { guildId, resources, notify, fail } = useDashboard();
  const draft = useConfigDraft<AutomodDraft>(emptyAutomodDraft, false, true);
  const { settings, rules } = draft.value;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [selectedKind, setSelectedKind] = useState<RuleKind>("presets");
  const { busy: saving, run } = useAsyncAction();
  const setSettings = (next: AutomodSettings) => draft.setValue(current => ({ ...current, settings: next }));
  const setRules = (next: Record<string, Rule> | ((current: Record<string, Rule>) => Record<string, Rule>)) => draft.setValue(current => ({ ...current, rules: typeof next === "function" ? next(current.rules) : next }));

  const { error: loadError, reload } = useApiLoad<AutomodGet>({
    request: signal => apiSend<AutomodGet>(guildEndpoint(guildId, "automod"), { signal }, "Не удалось загрузить автомодерацию."),
    onData: data => {
      // A poll response may arrive while the user is editing; never overwrite a dirty draft.
      if (draftRef.current.dirty) return;
      const next = Object.fromEntries(data.rules.map(rule => [rule.kind, rule]));
      draft.commit({ rules: next, settings: data.settings });
    },
  }, [guildId]);

  const ruleDirty = (kind: string, source: AutomodDraftState = draft) => source.saved !== null && (source.saved.rules[kind] === undefined || stableJson(source.saved.rules[kind], true) !== stableJson(source.value.rules[kind], true));
  const settingsDirty = (source: AutomodDraftState = draft) => source.saved !== null && stableJson(source.saved.settings, true) !== stableJson(source.value.settings, true);
  const dirty = draft.dirty;
  const needsSync = Object.values(rules).some(rule => rule.engine === "discord" && rule.syncState !== "synced");
  const hasSyncError = Object.values(rules).some(rule => rule.engine === "discord" && rule.syncState === "error");

  useEffect(() => {
    if (!needsSync || dirty) return;
    const timer = setInterval(reload, 5_000);
    return () => clearInterval(timer);
  }, [needsSync, dirty, reload]);

  async function saveRule(kind: string): Promise<boolean> {
    const currentDraft = draftRef.current;
    if (currentDraft.saved === null) return false;
    const current = currentDraft.value.rules[kind] ?? defaultRule(kind as RuleKind);
    const sent = await apiJson<{ unchanged?: boolean; syncState?: Rule["syncState"] }>(guildEndpoint(guildId, "automod"), "PUT", { scope: "rule", rule: current }, "Не удалось сохранить правило.");
    if (!sent.ok) { fail(sent.error); return false; }
    const saved = { ...current, ...(sent.data.syncState ? { syncState: sent.data.syncState } : {}) } as Rule;
    const apply = (value: AutomodDraft): AutomodDraft => ({ ...value, rules: { ...value.rules, [kind]: saved } });
    const latest = draftRef.current;
    if (stableJson(latest.value.rules[kind] ?? defaultRule(kind as RuleKind), true) === stableJson(current, true)) latest.patch(apply);
    else latest.markSaved(apply);
    return true;
  }

  async function saveSettings(settingsToSave: AutomodSettings): Promise<boolean> {
    const sent = await apiJson<{ unchanged?: boolean; syncState?: Rule["syncState"] }>(guildEndpoint(guildId, "automod"), "PUT", { scope: "settings", settings: settingsToSave }, "Не удалось сохранить общие настройки.");
    if (!sent.ok) { fail(sent.error); return false; }
    const currentDraft = draftRef.current;
    currentDraft.markSaved(value => ({ ...value, settings: settingsToSave }));
    if (sent.data.syncState === "pending") {
      currentDraft.setValue(value => ({ ...value, rules: markNativePending(value.rules) }));
      currentDraft.markSaved(value => ({ ...value, rules: markNativePending(value.rules) }));
    }
    return true;
  }

  async function save(report = true): Promise<boolean> {
    if (draftRef.current.saved === null) return false;
    return trackSave((async () => {
      let ok = true;
      if (settingsDirty(draftRef.current)) ok = await saveSettings(draftRef.current.value.settings) && ok;
      for (const def of RULE_LIST) if (ruleDirty(def.kind, draftRef.current)) ok = await saveRule(def.kind) && ok;
      if (ok && report) notify("Настройки автомодерации сохранены.");
      return ok;
    })());
  }

  function discard() {
    draftRef.current.reset();
  }

  useRegisterChanges("automod", { dirty, save, discard });

  if (draft.saved === null) return settingsGate(loadError, false, reload, "Загрузка настроек…");
  const channels = resources?.channels ?? [];
  const roles = resources?.roles ?? [];
  const enabledCount = RULE_LIST.filter(def => rules[def.kind]?.enabled).length;
  const selectedRule = rules[selectedKind] ?? defaultRule(selectedKind);
  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader
          title="Автомодерация"
          note={`${enabledCount} из ${RULE_LIST.length}${hasSyncError ? " · ошибка синхронизации" : needsSync ? " · синхронизация" : ""}`}
          action={<SaveButton saving={saving} disabled={!dirty} onClick={() => run(save)} label="Сохранить"/>}/>
        <details className="settings-details">
          <summary>Исключения и служебные каналы</summary>
          <div className="automod-global-grid">
            <div>
              <span className="field-label">Роли-исключения</span>
              <CheckList items={roles} selected={settings.exemptRoleIds} onChange={value => setSettings({ ...settings, exemptRoleIds: value })} label="Роли-исключения"/>
            </div>
            <div>
              <span className="field-label">Каналы-исключения</span>
              <CheckList items={channels} selected={settings.exemptChannelIds} onChange={value => setSettings({ ...settings, exemptChannelIds: value })} channel label="Каналы-исключения"/>
            </div>
          </div>
          <div className="automod-global-grid">
            <label>
              Trap-канал
              <Select value={settings.trapChannelId ?? ""} onChange={value => setSettings({ ...settings, trapChannelId: value || null })} ariaLabel="Trap-канал" options={channelOptions(channels, "Не выбран")}/>
            </label>
            <label>
              Канал уведомлений AutoMod
              <Select value={settings.alertChannelId ?? ""} onChange={value => setSettings({ ...settings, alertChannelId: value || null })} ariaLabel="Канал уведомлений AutoMod" options={channelOptions(channels, "Не выбран")}/>
            </label>
          </div>
        </details>
      </article>

      <Workbench list={<>
        <span className="workbench-group-title">Discord AutoMod</span>
        {NATIVE_RULES.map(def => <RuleRow key={def.kind} def={def} rule={rules[def.kind] ?? defaultRule(def.kind)} active={selectedKind === def.kind} onSelect={() => setSelectedKind(def.kind)}/>)}
        <span className="workbench-group-title">Фильтры бота</span>
        {BOT_RULES.map(def => <RuleRow key={def.kind} def={def} rule={rules[def.kind] ?? defaultRule(def.kind)} active={selectedKind === def.kind} onSelect={() => setSelectedKind(def.kind)}/>)}
      </>}>
        <RuleEditor rule={selectedRule} channels={channels} onChange={rule => setRules(value => ({ ...value, [rule.kind]: rule }))}/>
      </Workbench>
    </section>
  );
}
