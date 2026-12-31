<script lang="ts">
  import { type StatsGet, guildEndpoint } from "#contracts/dashboard.ts";
  import { apiGet } from "./api.ts";
  import { createApiResource, useDashboard } from "./state.svelte.ts";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import CardHeader from "./ui/CardHeader.svelte";
  import StatCard from "./ui/StatCard.svelte";
  import { formatDay, formatNumber } from "../../lib/format.ts";

  const PERIODS = [
    { key: "24h", label: "24 часа", long: "за 24 часа" },
    { key: "7d", label: "7 дней", long: "за 7 дней" },
    { key: "30d", label: "30 дней", long: "за 30 дней" },
  ] as const;

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const resources = $derived(dash.resources);
  const stats = $derived(resources?.stats ?? { members: null, online: null });
  let period = $state<"24h" | "7d" | "30d">("7d");

  const res = createApiResource<StatsGet | null>(
    signal => apiGet<StatsGet | null>(guildEndpoint(guildId, `stats?period=${period}`), signal),
    () => [guildId, period],
    null,
  );
  const totals = $derived(res.data?.totals ?? { joins: 0, leaves: 0, messages: 0, moderation: 0 });
  const points = $derived(res.data?.points ?? []);
  const peakHour = $derived(res.data?.peakHour ?? null);
  const max = $derived(Math.max(1, ...points.map(p => p.messages)));
  const avg = $derived(points.length ? Math.round(points.reduce((sum, p) => sum + p.messages, 0) / points.length) : 0);
  const periodLabel = $derived(PERIODS.find(item => item.key === period)!.long);
  const balance = $derived(totals.joins - totals.leaves);
</script>

{#snippet topCard(title: string, rows: { key: string; name: string; value: number }[] | undefined, empty: string, rank: boolean)}
  <article class="card settings-card">
    <h2>{title}</h2>
    {#if rows?.length}
      <div class="top-list">
        {#each rows as row, index (row.key)}
          <div class={rank ? "top-item" : "top-item no-rank"}>
            {#if rank}<span class="top-rank">{index + 1}</span>{/if}
            <span class="top-name">{row.name}</span>
            <span class="top-value">{formatNumber(row.value)}</span>
          </div>
        {/each}
      </div>
    {:else}
      <p class="hint">{empty}</p>
    {/if}
  </article>
{/snippet}

<section class="panel-stack">
  <div class="period-switch" role="group" aria-label="Период">
    {#each PERIODS as item (item.key)}
      <button type="button" class={period === item.key ? "active" : ""} aria-pressed={period === item.key} onclick={() => { period = item.key; }}>{item.label}</button>
    {/each}
  </div>
  <SettingsGate error={res.error} loaded={!res.loading} onRetry={res.reload} empty={res.data === null} emptyText="Нет данных за период">
    <div class="stat-cards">
      <StatCard label="Участники" value={stats.members != null ? formatNumber(stats.members) : "—"} hint="сейчас на сервере" />
      <StatCard label="Онлайн" value={stats.online != null ? formatNumber(stats.online) : "—"} hint="в сети сейчас" />
      <StatCard label="Сообщения" value={formatNumber(totals.messages)} hint={periodLabel} />
      <StatCard label="Приток участников" value={balance >= 0 ? `+${formatNumber(balance)}` : formatNumber(balance)} hint={`${formatNumber(totals.joins)} пришло · ${formatNumber(totals.leaves)} ушло`} />
    </div>
    <article class="card chart-card">
      <CardHeader title="Активность сообщества" muted={period === "24h" ? "Сообщения по часам." : "Сообщения по дням."}>
        {#snippet action()}
          {#if points.length}<span class="chart-average-label">среднее {formatNumber(avg)}</span>{/if}
        {/snippet}
      </CardHeader>
      {#if !points.length}
        <p class="hint">Пока нет данных {periodLabel}.</p>
      {:else}
        <div class="activity-chart" role="img" aria-label={`Активность сообщества ${periodLabel}: пик ${formatNumber(max)} сообщений, среднее ${formatNumber(avg)}.`}>
          <div class="chart-track" style={`--chart-count: ${points.length}`}>
            <i class="chart-average" style={`bottom: ${Math.min(97, (avg / max) * 100)}%`}></i>
            {#each points as p, index (`${p.label}-${index}`)}
              <div class={`chart-day${p.messages === max ? " top" : ""}`} data-v={`${p.label} · ${formatNumber(p.messages)}`}>
                <span class="bar-wrap"><i class="bar" style={`height: ${Math.max(2, (p.messages / max) * 100)}%`}></i></span>
                <time>{p.label}</time>
              </div>
            {/each}
          </div>
        </div>
      {/if}
    </article>
    <div class="stats-detail-grid">
      {@render topCard("Топ-каналы", res.data?.topChannels.map(row => ({ key: row.id, name: `# ${row.name}`, value: row.messages })), "Нет данных.", true)}
      {@render topCard("Топ-пользователи", res.data?.topUsers.map(row => ({ key: row.id, name: row.name, value: row.messages })), "Нет данных.", true)}
      {@render topCard("Модерация", res.data?.moderation.map(row => ({ key: row.type, name: row.label, value: row.count })), `Нет действий модерации ${periodLabel}.`, false)}
      <article class="card settings-card">
        <h2>Пик активности</h2>
        {#if peakHour}
          <p class="peak-value">{formatNumber(peakHour.messages)} <small>сообщений в час</small></p>
        {:else}
          <p class="hint">Нет данных.</p>
        {/if}
        <p class="muted">{peakHour ? `${formatDay(peakHour.day)} ${String(peakHour.hour).padStart(2, "0")}:00 UTC` : "Час с наибольшим числом сообщений."}</p>
      </article>
    </div>
  </SettingsGate>
</section>
