<script lang="ts">
  import { PUNISHMENTS, RULES, type Punishment, type Rule } from "#lib/automod/rules.ts";
  import { punishmentLabelsM } from "#lib/labels.ts";
  import { STARTER_WORDS } from "#lib/automod/starter-words.ts";
  import { MAX_TIMEOUT_SECONDS } from "#lib/constants.ts";
  import type { Channel } from "./types.ts";
  import NumberField from "./ui/NumberField.svelte";
  import Select from "./ui/Select.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import AutomodField from "./AutomodField.svelte";

  let { rule, channels, onChange }: { rule: Rule; channels: Channel[]; onChange: (rule: Rule) => void } = $props();

  const def = $derived(RULES[rule.kind]);
  const config = $derived(rule.config as Record<string, unknown>);

  function updateConfig(ruleValue: Rule, key: string, value: unknown): Rule {
    return { ...ruleValue, config: { ...(ruleValue.config as Record<string, unknown>), [key]: value } } as Rule;
  }
  const setConfig = (key: string, value: unknown) => onChange(updateConfig(rule, key, value));
  const addStarter = (lang: "ru" | "en") => {
    const current = Array.isArray(config.keywords) ? config.keywords as string[] : [];
    setConfig("keywords", [...new Set([...current.filter(Boolean), ...STARTER_WORDS[lang]])]);
  };
</script>

<article class="card workbench-editor">
  <div class="workbench-editor-head">
    <div>
      <h2>{def.title.ru}</h2>
    </div>
    <div class="rule-head-actions">
      {#if rule.engine === "discord"}
        {#if rule.syncState === "error"}
          <StatusPill tone="pill-err">Ошибка</StatusPill>
        {:else if rule.syncState === "pending"}
          <StatusPill tone="pill-info">Синхронизация</StatusPill>
        {:else}
          <StatusPill tone="pill-ok">Готово</StatusPill>
        {/if}
      {/if}
      <label class="switch">
        <input type="checkbox" aria-label={`Включить правило «${def.title.ru}»`} checked={rule.enabled} onchange={event => onChange({ ...rule, enabled: event.currentTarget.checked })} />
        <span></span>
      </label>
    </div>
  </div>
  <div class={`workbench-editor-body${def.fields.length === 0 ? " is-simple" : ""}`}>
    {#if def.fields.length > 0}
      <div class="rule-config">
        {#each def.fields.filter(field => !field.showWhen || field.showWhen(config)) as field (field.key)}
          <AutomodField spec={field} value={config[field.key]} {channels} onChange={value => setConfig(field.key, value)} />
        {/each}
        {#if rule.kind === "keywords" || rule.kind === "profiles"}
          <div class="row-actions field-wide">
            <button type="button" class="btn secondary small" onclick={() => addStarter("ru")}>Добавить RU-список</button>
            <button type="button" class="btn secondary small" onclick={() => addStarter("en")}>Добавить EN-список</button>
          </div>
        {/if}
      </div>
    {/if}
    <aside class="punishment-box">
      <span class="field-label">Наказание</span>
      <label>
        Действие
        <Select
          value={rule.punishment}
          onChange={value => onChange({ ...rule, punishment: value as Punishment, escalation: value === "timeout" ? rule.escalation : false })}
          ariaLabel="Наказание"
          options={PUNISHMENTS.map(value => ({ value, label: punishmentLabelsM[value].ru }))}
        />
      </label>
      {#if rule.punishment === "timeout"}
        <NumberField
          label="Тайм-аут, минут"
          min={1}
          max={Math.floor(MAX_TIMEOUT_SECONDS / 60)}
          value={Math.max(1, Math.round(rule.timeoutSeconds / 60))}
          onChange={minutes => onChange({ ...rule, timeoutSeconds: Math.min(MAX_TIMEOUT_SECONDS, Math.max(1, minutes) * 60) })}
        />
      {/if}
      {#if rule.punishment === "timeout"}
        <ToggleRow label="Усиливать при повторах" checked={rule.escalation} onChange={escalation => onChange({ ...rule, escalation })} />
      {/if}
    </aside>
  </div>
  {#if rule.kind === "mentions"}<p class="hint">Встроенное правило Discord Mention Spam не изменяется ботом. Бот создаёт отдельное правило; если Discord не разрешит второй слот, покажет ошибку синхронизации.</p>{/if}
  {#if rule.engine === "discord" && rule.syncState === "error" && rule.syncError}<p class="hint">{rule.syncError}</p>{/if}
</article>
