<script lang="ts">
  import CardHeader from "./ui/CardHeader.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import { channelOptions } from "#contracts/dashboard.ts";
  import type { AchievementSeriesKey, AchievementsSettingsDto } from "#contracts/achievements.ts";
  import { ACHIEVEMENT_SERIES, type AchievementSeriesDefinition } from "#lib/achievements/catalog.ts";
  import { rankCardDesign } from "#lib/rank/designs.ts";
  import { formatNumber } from "../../lib/format.ts";
  import { createSettingsTab, useDashboard } from "./state.svelte.ts";

  const dash = useDashboard();
  const tab = createSettingsTab("achievements");
  const value = $derived(tab.value);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);
  const channels = $derived(dash.resources?.channels ?? []);
  const channelChoices = $derived(channelOptions(channels, "Выберите канал"));
  const set = (patch: Partial<AchievementsSettingsDto>) => tab.setValue({ ...value, ...patch });
  const seriesEnabled = (key: AchievementSeriesKey): boolean => value.series.find(entry => entry.key === key)?.enabled !== false;
  const setSeries = (key: AchievementSeriesKey, enabled: boolean) => tab.setValue({
    ...value,
    series: value.series.map(entry => entry.key === key ? { ...entry, enabled } : entry),
  });
  const activeSeries = $derived(value.series.filter(entry => entry.enabled).length);
  const seriesRows = $derived(ACHIEVEMENT_SERIES.map(series => ({
    series,
    enabled: seriesEnabled(series.key),
    design: rankCardDesign(series.cardId),
  })));

  function formatTarget(series: AchievementSeriesDefinition, target: number): string {
    if (series.unit === "seconds") {
      if (target >= 3600) return `${formatNumber(target / 3600)} ч`;
      return `${formatNumber(target / 60)} мин`;
    }
    if (series.unit === "level") return `ур. ${formatNumber(target)}`;
    return formatNumber(target);
  }
</script>

<SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload}>
  <section class="panel-stack">
    <article class={value.enabled ? "card settings-card" : "card settings-card is-off"}>
      <CardHeader title="Достижения">
        {#snippet note()}
          <StatusPill tone={value.enabled ? "pill-ok" : ""}>{value.enabled ? "Включены" : "Выключены"}</StatusPill>
        {/snippet}
        {#snippet action()}
          <ToggleRow label="Включить систему достижений" checked={value.enabled} onChange={enabled => set({ enabled })} hideLabel />
        {/snippet}
      </CardHeader>
      <div class="level-metrics">
        <div class="level-metric"><span>Серий</span><strong>{ACHIEVEMENT_SERIES.length}</strong></div>
        <div class="level-metric"><span>Активно серий</span><strong>{activeSeries}</strong></div>
        <div class="level-metric"><span>Уведомления</span><strong>{value.notifyEnabled ? "вкл" : "выкл"}</strong></div>
      </div>
      {#if !value.enabled}<p class="level-note">Прогресс и уведомления не обновляются, пока система достижений выключена. Настройки можно подготовить заранее.</p>{/if}
    </article>

    <article class="card settings-card">
      <CardHeader title="Уведомления" muted="Куда бот пишет о новом уровне достижения и открытии карточки." />
      <ToggleRow label="Уведомлять о достижениях в выбранный канал" checked={value.notifyEnabled} onChange={notifyEnabled => set({ notifyEnabled })} />
      {#if value.notifyEnabled}
        <label class="labeled-field">
          <span>Канал уведомлений</span>
          <Select
            value={value.notifyChannelId ?? ""}
            onChange={notifyChannelId => set({ notifyChannelId: notifyChannelId || null })}
            ariaLabel="Канал уведомлений о достижениях"
            options={channelChoices}
            placeholder="Выберите канал"
          />
        </label>
      {/if}
    </article>

    <article class="card settings-card">
      <CardHeader title="Серии достижений" muted="Уровни открываются по мере накопления прогресса. Максимальный уровень серии навсегда открывает стиль карточки /rank." />
      <div class="cleanup-list">
        {#each seriesRows as row (row.series.key)}
          <div class={`cleanup-item achievement-series${!row.enabled ? " is-off" : ""}`}>
            <div>
              <strong>{row.series.emoji} {row.series.title.ru}</strong>
              <p class="muted">{row.series.description.ru}</p>
              <div class="achievement-tier-list">
                {#each row.series.tiers as tier (tier.tier)}
                  <span>{tier.emoji} {tier.title.ru} — {formatTarget(row.series, tier.target)}</span>
                {/each}
              </div>
              <p class="muted">Максимальный уровень открывает карточку «{row.design?.title.ru ?? row.series.cardId}».</p>
            </div>
            <ToggleRow label={`Включить серию «${row.series.title.ru}»`} checked={row.enabled} onChange={next => setSeries(row.series.key, next)} />
          </div>
        {/each}
      </div>
    </article>
  </section>
</SettingsGate>
