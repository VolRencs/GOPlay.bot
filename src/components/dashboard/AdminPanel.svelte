<script lang="ts">
  import { LogOut } from "@lucide/svelte";
  import { apiGet, apiJson } from "./api.ts";
  import { createApiResource } from "./hooks.svelte.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import ConfirmHost from "./ui/ConfirmHost.svelte";
  import ModalShell from "./ui/ModalShell.svelte";
  import SettingsSkeleton from "./ui/SettingsSkeleton.svelte";
  import StatCard from "./ui/StatCard.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import { createAsyncAction } from "./actions.svelte.ts";
  import { formatNumber } from "../../lib/format.ts";
  import type { AdminDataDto, AdminGuildDto } from "#contracts/dashboard.ts";

  function uptime(ms: number) {
    const total = Math.floor(ms / 60_000), d = Math.floor(total / 1440), h = Math.floor((total % 1440) / 60), m = total % 60;
    return `${d ? `${d} д ` : ""}${h} ч ${m} мин`;
  }

  const leaveTitleId = $props.id();
  const resource = createApiResource<AdminDataDto | null>(
    signal => apiGet<AdminDataDto>("/api/admin", signal),
    () => [],
    null,
  );
  const data = $derived(resource.data);
  const loadError = $derived(resource.error);
  let actionError = $state("");
  let leaveTarget = $state<AdminGuildDto | null>(null);
  let notice = $state("");
  const action = createAsyncAction();
  const error = $derived(actionError || loadError);
  const retry = () => { actionError = ""; resource.reload(); };

  const doLeave = (wipe: boolean) => {
    const target = leaveTarget;
    if (!target) return;
    const id = target.id;
    void action.run(async () => {
      actionError = ""; notice = "";
      const sent = await apiJson<{ leftOnDiscord?: boolean; wiped?: boolean; warning?: string }>(`/api/admin/guilds/${id}`, "POST", { wipe, confirm: true }, "Не удалось выполнить выход.");
      if (!sent.ok) { leaveTarget = null; actionError = sent.error; return; }
      const result = sent.data;
      leaveTarget = null;
      if (!result.leftOnDiscord && !wipe) {
        if (!(await confirmAction("Бот уже не на этом сервере. Стереть оставшиеся данные?", "Стереть", "danger"))) return;
        const wiped = await apiJson<{ wiped?: boolean; warning?: string }>(`/api/admin/guilds/${id}`, "POST", { wipe: true, confirm: true }, "Не удалось стереть данные.");
        if (!wiped.ok) { actionError = wiped.error; return; }
        notice = wiped.data.wiped === false ? (wiped.data.warning ?? "Данные стёрты не полностью.") : `Данные сервера «${target.name}» полностью стёрты.`;
      } else if (wipe && result.wiped === false) {
        notice = result.warning ?? `Данные сервера «${target.name}» стёрты не полностью.`;
      } else notice = wipe ? `Данные сервера «${target.name}» полностью стёрты.` : `Бот вышел с сервера «${target.name}».`;
      resource.reload();
    });
  };
</script>

{#if error}<p class="error-note" role="alert">⚠ {error} <button type="button" class="btn secondary small" onclick={retry}>Повторить</button></p>{/if}
{#if notice}<p class="notice" role="status">✓ {notice}</p>{/if}
<section class="panel-stack">
  {#if data === null}
    {#if !loadError}<SettingsSkeleton />{/if}
  {:else}
    <article class="card settings-card">
      <CardHeader muted={data.uptimeMs !== null ? `Uptime: ${uptime(data.uptimeMs)}.` : "Uptime недоступен."}>
        {#snippet title()}Статус бота <StatusPill tone={data.online ? "pill-ok" : "pill-err"}>{data.online ? "онлайн" : "оффлайн"}</StatusPill>{/snippet}
      </CardHeader>
      <div class="stat-cards">
        <StatCard label="Серверов" value={formatNumber(data.guildCount)} hint="всего у бота" />
        <StatCard label="Сообщения" value={formatNumber(data.messages7d)} hint="за 7 дней по всем серверам" />
        <StatCard label="Модерация" value={formatNumber(data.moderation7d)} hint="срабатываний за 7 дней" />
        <StatCard label="Участники" value={data.members !== null ? formatNumber(data.members) : "—"} hint="во всех серверах" />
      </div>
    </article>
    <article class="card settings-card">
      <CardHeader title="Серверы" muted="Все серверы, где есть бот. Выход из сервера сохраняет настройки; стереть их можно отдельной кнопкой." />
      {#if data.guilds.length}
        <div class="cleanup-list">
          {#each data.guilds as g (g.id)}
            <div class="cleanup-item">
              <div>
                <strong>{g.name}</strong>
                <p>{formatNumber(g.messages)} сообщений · {g.panels} панелей · {g.events} событий · ID {g.id}</p>
              </div>
              <button type="button" class="btn danger" disabled={action.busy} onclick={() => { leaveTarget = g; }}><LogOut size={16} />Выйти с сервера</button>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">Бот пока не добавлен ни на один сервер.</p>
      {/if}
    </article>
  {/if}
</section>
{#if leaveTarget}
  <ModalShell labelledBy={leaveTitleId} onClose={() => { if (!action.busy) leaveTarget = null; }}>
    <h2 id={leaveTitleId}>Выйти с сервера «{leaveTarget.name}»?</h2>
    <p class="muted">Выберите, что сделать с данными этого сервера в базе бота.</p>
    <div class="modal-actions modal-actions-column">
      <button type="button" class="btn" disabled={action.busy} onclick={() => void doLeave(false)}>Просто выйти</button>
      <button type="button" class="btn danger" disabled={action.busy} onclick={() => { doLeave(true); }}>Выйти и стереть все данные</button>
      <button type="button" data-autofocus class="btn secondary" disabled={action.busy} onclick={() => { leaveTarget = null; }}>Отмена</button>
    </div>
  </ModalShell>
{/if}
<ConfirmHost />
