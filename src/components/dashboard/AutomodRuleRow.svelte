<script lang="ts">
  import { LINK_MODE_LABELS, PRESET_LABELS, type Rule, type RuleDefinition } from "#lib/automod/rules.ts";
  import { punishmentLabelsM } from "#lib/labels.ts";

  let { def, rule, active, onSelect }: { def: RuleDefinition; rule: Rule; active: boolean; onSelect: () => void } = $props();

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

<button type="button" class={`workbench-item${active ? " active" : ""}`} aria-pressed={active} onclick={onSelect}>
  <span class={`workbench-dot${rule.enabled ? " on" : ""}`}></span>
  <span class="workbench-item-main">
    <strong>{def.title.ru}</strong>
    <small>{summaryOf(rule)}</small>
  </span>
  {#if rule.engine === "discord" && rule.syncState === "error"}
    <span class="pill pill-err" aria-label="Ошибка синхронизации">!</span>
  {/if}
</button>
