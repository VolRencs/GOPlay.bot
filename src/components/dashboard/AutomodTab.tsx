"use client";

import { useEffect, useState } from "react";
import { BOT_RULES, LINK_MODE_LABELS, NATIVE_RULES, PRESETS, PRESET_LABELS, PUNISHMENTS, PUNISHMENT_LABELS, RULES, RULE_LIST, defaultRule, defaultSettings, type AutomodEvent, type AutomodGet, type AutomodSettings, type FieldSpec, type Punishment, type Rule, type RuleDefinition, type RuleKind } from "#lib/automod/rules.ts";
import { STARTER_WORDS } from "#lib/automod/starter-words.ts";
import { MAX_TIMEOUT_SECONDS } from "#lib/constants.ts";
import { stableJson } from "#lib/json.ts";
import { apiJson, apiSend } from "./api.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.tsx";
import { useApiLoad } from "./hooks.ts";
import type { Channel } from "./types.ts";
import { CardHeader, CheckList, NumberField, SaveButton, SectionError, Select, channelOptions, useAsyncAction } from "./ui.tsx";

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
  return rule.punishment === "none" ? "без наказания" : PUNISHMENT_LABELS[rule.punishment].ru.toLowerCase();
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
  if (rule.kind === "links") return `${LINK_MODE_LABELS[(config.mode ?? "block_all") as keyof typeof LINK_MODE_LABELS].ru}${config.blockInvites === false ? "" : " + инвайты"} · ${punishmentLabel(rule)}`;
  if (rule.kind === "channelPolicy") return `Каналов: ${list("linkOnly").length + list("mediaOnly").length} · ${punishmentLabel(rule)}`;
  return `Расширений: ${list("extensions").length} · ${punishmentLabel(rule)}`;
}

function SyncBadge({ rule }: { rule: Rule }) {
  if (rule.engine !== "discord") return null;
  if (rule.syncState === "error") return <span className="pill pill-err" title={rule.syncError ?? ""}>Ошибка</span>;
  if (rule.syncState === "pending") return <span className="pill pill-info">Синхронизация</span>;
  return <span className="pill pill-ok">Готово</span>;
}

function Field({ spec, value, channels, onChange }: { spec: FieldSpec; value: unknown; channels: Channel[]; onChange: (value: unknown) => void }) {
  if (spec.type === "int") {
    return <NumberField label={<>{spec.label.ru}{spec.suffix ? <span className="muted"> ({spec.suffix})</span> : null}</>} min={spec.min} max={spec.max} value={Number(value ?? spec.default)} onChange={onChange}/>;
  }
  if (spec.type === "toggle") {
    return <label className="check-row"><input type="checkbox" checked={Boolean(value ?? spec.default)} onChange={event => onChange(event.currentTarget.checked)}/> {spec.label.ru}</label>;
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
        {spec.hint && <span className="hint">{spec.hint.ru}</span>}
      </div>
    );
  }
  const list = Array.isArray(value) ? value as string[] : spec.default;
  return (
    <label className="field-wide">
      {spec.label.ru}
      <textarea rows={2} value={list.join("\n")} placeholder={spec.placeholder} onChange={event => onChange(event.currentTarget.value.split("\n"))}/>
      <span className="hint">{spec.hint?.ru ?? "По одному в строке."} {list.filter(Boolean).length}/{spec.maxItems}</span>
    </label>
  );
}

function RuleRow({ def, rule, active, onSelect }: { def: RuleDefinition; rule: Rule; active: boolean; onSelect: () => void }) {
  return (
    <button type="button" className={`automod-rule-item${active ? " active" : ""}`} aria-pressed={active} onClick={onSelect}>
      <span className={`automod-dot${rule.enabled ? " on" : ""}`}/>
      <span className="automod-rule-item-main">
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
    <article className="card automod-editor">
      <div className="automod-editor-head">
        <div>
          <h2>{def.title.ru}</h2>
          <p className="muted">{def.description.ru}</p>
        </div>
        <div className="rule-head-actions">
          <SyncBadge rule={rule}/>
          <label className="switch">
            <input type="checkbox" aria-label={`Включить правило «${def.title.ru}»`} checked={rule.enabled} onChange={event => onChange({ ...rule, enabled: event.currentTarget.checked })}/>
            <span/>
          </label>
        </div>
      </div>
      <div className="automod-editor-body">
        <div className="rule-config">
          {def.fields.length === 0 && <p className="hint field-wide">Дополнительных параметров нет — правило работает на стороне Discord.</p>}
          {def.fields.map(field => <Field key={field.key} spec={field} value={config[field.key]} channels={channels} onChange={value => setConfig(field.key, value)}/>)}
          {(rule.kind === "keywords" || rule.kind === "profiles") && (
            <div className="row-actions field-wide">
              <button type="button" className="btn secondary small" onClick={() => addStarter("ru")}>Добавить RU-список</button>
              <button type="button" className="btn secondary small" onClick={() => addStarter("en")}>Добавить EN-список</button>
            </div>
          )}
          {rule.engine === "discord" && rule.syncState === "error" && rule.syncError && <p className="hint field-wide">{rule.syncError}</p>}
        </div>
        <aside className="punishment-box">
          <span className="field-label">Наказание</span>
          <label>
            Действие
            <Select value={rule.punishment} onChange={value => onChange({ ...rule, punishment: value as Punishment, escalation: value === "timeout" ? rule.escalation : false })} ariaLabel="Наказание" options={PUNISHMENTS.map(value => ({ value, label: PUNISHMENT_LABELS[value].ru }))}/>
          </label>
          {rule.punishment === "timeout" && (
            <NumberField label="Тайм-аут, минут" min={1} max={Math.floor(MAX_TIMEOUT_SECONDS / 60)} value={Math.max(1, Math.round(rule.timeoutSeconds / 60))} onChange={minutes => onChange({ ...rule, timeoutSeconds: Math.min(MAX_TIMEOUT_SECONDS, Math.max(1, minutes) * 60) })}/>
          )}
          {rule.punishment === "timeout" && def.supportsEscalation && (
            <label className="check-row"><input type="checkbox" checked={rule.escalation} onChange={event => onChange({ ...rule, escalation: event.currentTarget.checked })}/> Усиливать при повторах</label>
          )}
          {rule.engine === "discord" && rule.punishment === "timeout" && !["keywords", "mentions"].includes(rule.kind) && <span className="hint">Тайм-аут применит бот после блокировки.</span>}
        </aside>
      </div>
    </article>
  );
}

function EventsCard({ events }: { events: AutomodEvent[] }) {
  return (
    <details className="card settings-card automod-details">
      <summary>Последние срабатывания</summary>
      {events.length ? (
        <div className="automod-events">
          {events.slice(0, 10).map(event => {
            const title = event.ruleKind === "trap" ? "Trap-канал" : event.ruleKind in RULES ? RULES[event.ruleKind as RuleKind].title.ru : event.ruleKind;
            const action = event.action === "none" ? "блокировка" : PUNISHMENT_LABELS[event.action as Punishment]?.ru ?? event.action;
            return (
              <div className="automod-event" key={event.id}>
                <span>{new Date(event.createdAt).toLocaleString("ru-RU")}</span>
                <strong>{title}</strong>
                <span>{action}</span>
                <span className="muted">{event.channelId ? `#${event.channelId}` : "—"} · {event.userId}</span>
              </div>
            );
          })}
        </div>
      ) : <p className="muted">Срабатываний пока не было.</p>}
    </details>
  );
}

export function AutomodTab() {
  const { guildId, resources, notify, fail } = useDashboard();
  const [settings, setSettings] = useState<AutomodSettings>(defaultSettings);
  const [rules, setRules] = useState<Record<string, Rule>>({});
  const [events, setEvents] = useState<AutomodEvent[]>([]);
  const [savedSettings, setSavedSettings] = useState<AutomodSettings | null>(null);
  const [savedRules, setSavedRules] = useState<Record<string, Rule> | null>(null);
  const [selectedKind, setSelectedKind] = useState<RuleKind>("presets");
  const { busy: saving, run } = useAsyncAction();

  const { error: loadError, reload } = useApiLoad<AutomodGet>({
    request: signal => apiSend<AutomodGet>(`/api/guilds/${guildId}/automod`, { signal }, "Не удалось загрузить автомодерацию."),
    onData: data => {
      const next = Object.fromEntries(data.rules.map(rule => [rule.kind, rule]));
      setRules(next);
      setSettings(data.settings);
      setEvents(data.events);
      setSavedRules(next);
      setSavedSettings(data.settings);
    },
  }, [guildId]);

  const ruleDirty = (kind: string) => savedRules !== null && (savedRules[kind] === undefined || stableJson(savedRules[kind]) !== stableJson(rules[kind]));
  const rulesDirty = RULE_LIST.some(def => ruleDirty(def.kind));
  const settingsDirty = savedSettings !== null && stableJson(savedSettings) !== stableJson(settings);
  const dirty = rulesDirty || settingsDirty;
  const needsSync = Object.values(rules).some(rule => rule.engine === "discord" && rule.syncState !== "synced");
  const hasSyncError = Object.values(rules).some(rule => rule.engine === "discord" && rule.syncState === "error");

  useEffect(() => {
    if (!needsSync || dirty) return;
    const timer = setInterval(reload, 5_000);
    return () => clearInterval(timer);
  }, [needsSync, dirty, reload]);

  async function saveRule(kind: string): Promise<boolean> {
    if (savedRules === null) return false;
    const current = rules[kind] ?? defaultRule(kind as RuleKind);
    const sent = await apiJson<{ unchanged?: boolean; syncState?: Rule["syncState"] }>(`/api/guilds/${guildId}/automod`, "PUT", { scope: "rule", rule: current }, "Не удалось сохранить правило.");
    if (!sent.ok) { fail(sent.error); return false; }
    const saved = { ...current, ...(sent.data.syncState ? { syncState: sent.data.syncState } : {}) } as Rule;
    setRules(value => stableJson(value[kind] ?? defaultRule(kind as RuleKind)) === stableJson(current) ? { ...value, [kind]: saved } : value);
    setSavedRules(value => value ? { ...value, [kind]: saved } : { [kind]: saved });
    return true;
  }

  async function saveSettings(): Promise<boolean> {
    const sent = await apiJson<{ unchanged?: boolean; syncState?: Rule["syncState"] }>(`/api/guilds/${guildId}/automod`, "PUT", { scope: "settings", settings }, "Не удалось сохранить общие настройки.");
    if (!sent.ok) { fail(sent.error); return false; }
    setSavedSettings(settings);
    if (sent.data.syncState === "pending") {
      setRules(value => markNativePending(value));
      setSavedRules(value => value ? markNativePending(value) : value);
    }
    return true;
  }

  async function save(report = true): Promise<boolean> {
    if (savedRules === null || savedSettings === null) return false;
    let ok = true;
    if (settingsDirty) ok = await saveSettings() && ok;
    for (const def of RULE_LIST) if (ruleDirty(def.kind)) ok = await saveRule(def.kind) && ok;
    if (ok && report) notify("Настройки автомодерации сохранены.");
    return ok;
  }

  function discard() {
    if (savedRules) setRules(savedRules);
    if (savedSettings) setSettings(savedSettings);
  }

  useRegisterChanges("automod", { dirty, save, discard });

  if (loadError) return <SectionError message={loadError} onRetry={reload}/>;
  if (savedRules === null || savedSettings === null) return <p className="muted">Загрузка настроек…</p>;
  const channels = resources?.channels ?? [];
  const roles = resources?.roles ?? [];
  const enabledCount = RULE_LIST.filter(def => rules[def.kind]?.enabled).length;
  const selectedRule = rules[selectedKind] ?? defaultRule(selectedKind);
  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader
          title="Автомодерация"
          note={settings.enabled ? `${enabledCount} из ${RULE_LIST.length}${hasSyncError ? " · ошибка синхронизации" : needsSync ? " · синхронизация" : ""}` : "выключена"}
          muted="Discord AutoMod блокирует до отправки. Бот проверяет ссылки, файлы, стиль и флуд."
          action={<SaveButton saving={saving} onClick={() => run(save)} label="Сохранить"/>}/>
        <div className="automod-toolbar-main">
          <label className="check-row">
            <input type="checkbox" checked={settings.enabled} onChange={event => setSettings({ ...settings, enabled: event.currentTarget.checked })}/> Включена
          </label>
          <label className="check-row">
            <input type="checkbox" checked={settings.exemptModerators} onChange={event => setSettings({ ...settings, exemptModerators: event.currentTarget.checked })}/> Не трогать модераторов
          </label>
          <span className="hint">Владелец, администраторы и Manage Server исключены всегда.</span>
        </div>
        <details className="automod-details">
          <summary>Исключения и служебные каналы</summary>
          <div className="automod-global-grid">
            <div>
              <span className="field-label">Роли-исключения</span>
              <CheckList items={roles} selected={settings.exemptRoleIds} onChange={value => setSettings({ ...settings, exemptRoleIds: value })} label="Роли-исключения"/>
              <span className="hint">До 20 ролей.</span>
            </div>
            <div>
              <span className="field-label">Каналы-исключения</span>
              <CheckList items={channels} selected={settings.exemptChannelIds} onChange={value => setSettings({ ...settings, exemptChannelIds: value })} channel label="Каналы-исключения"/>
              <span className="hint">До 50 каналов.</span>
            </div>
          </div>
          <div className="automod-global-grid">
            <label>
              Trap-канал
              <Select value={settings.trapChannelId ?? ""} onChange={value => setSettings({ ...settings, trapChannelId: value || null })} ariaLabel="Trap-канал" options={channelOptions(channels, "Не выбран")}/>
              <span className="hint">Удаляет сообщение, чистит историю за 24 часа и банит.</span>
            </label>
            <label>
              Канал уведомлений AutoMod
              <Select value={settings.alertChannelId ?? ""} onChange={value => setSettings({ ...settings, alertChannelId: value || null })} ariaLabel="Канал уведомлений AutoMod" options={channelOptions(channels, "Не выбран")}/>
              <span className="hint">Необязательно.</span>
            </label>
          </div>
        </details>
      </article>

      <div className="automod-workbench">
        <aside className="card automod-rule-list">
          <span className="automod-group-title">Discord AutoMod</span>
          {NATIVE_RULES.map(def => <RuleRow key={def.kind} def={def} rule={rules[def.kind] ?? defaultRule(def.kind)} active={selectedKind === def.kind} onSelect={() => setSelectedKind(def.kind)}/>)}
          <span className="automod-group-title">Фильтры бота</span>
          {BOT_RULES.map(def => <RuleRow key={def.kind} def={def} rule={rules[def.kind] ?? defaultRule(def.kind)} active={selectedKind === def.kind} onSelect={() => setSelectedKind(def.kind)}/>)}
        </aside>
        <RuleEditor rule={selectedRule} channels={channels} onChange={rule => setRules(value => ({ ...value, [rule.kind]: rule }))}/>
      </div>

      <EventsCard events={events}/>
    </section>
  );
}
