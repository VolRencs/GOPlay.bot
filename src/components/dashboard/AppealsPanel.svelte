<script lang="ts">
  import { appealStatusMeta, punishmentLabel } from "#lib/labels.ts";
  import type { AppealsListDto, AppealDto } from "#contracts/appeals.ts";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import Select from "./ui/Select.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import { createAsyncAction } from "./actions.svelte.ts";
  import { formatTime } from "../../lib/format.ts";
  import { apiGet, apiJson } from "./api.ts";
  import { createApiResource, createPanelAction } from "./hooks.svelte.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { guildEndpoint } from "#contracts/dashboard.ts";

  type AppealsPage = { appeals: AppealDto[]; hasMore: boolean };

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const initialFilters = { status: "all", userId: "", moderatorId: "", from: "", to: "" };
  let filters = $state.raw({ ...initialFilters });
  let expanded = $state<number | null>(null);
  let comment = $state("");
  let moreError = $state("");
  let moreController: AbortController | null = null;
  let debouncedFilters = $state.raw({ ...initialFilters });

  $effect(() => {
    const current = { status: filters.status, userId: filters.userId, moderatorId: filters.moderatorId, from: filters.from, to: filters.to };
    if (current.status === debouncedFilters.status && current.userId === debouncedFilters.userId && current.moderatorId === debouncedFilters.moderatorId && current.from === debouncedFilters.from && current.to === debouncedFilters.to) return;
    const timer = setTimeout(() => { debouncedFilters = current; }, 300);
    return () => clearTimeout(timer);
  });

  const panelAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });
  const moreAction = createAsyncAction();

  const query = (nextOffset: number, f: typeof debouncedFilters) => {
    const params = new URLSearchParams({ status: f.status, limit: "100", offset: String(nextOffset) });
    if (f.userId.trim()) params.set("userId", f.userId.trim());
    if (f.moderatorId.trim()) params.set("moderatorId", f.moderatorId.trim());
    if (f.from) params.set("from", String(new Date(`${f.from}T00:00:00`).getTime()));
    if (f.to) params.set("to", String(new Date(`${f.to}T23:59:59.999`).getTime()));
    return params;
  };
  const loadPage = (nextOffset: number, signal?: AbortSignal, f = debouncedFilters) =>
    apiGet<AppealsListDto>(guildEndpoint(guildId, `appeals?${query(nextOffset, f)}`), signal);
  const toPage = (appeals: AppealDto[], hasMore = appeals.length >= 100): AppealsPage => ({ appeals, hasMore });

  const res = createApiResource<AppealsPage | null>(
    async signal => {
      const result = await loadPage(0, signal);
      return result.ok ? { ok: true, data: toPage(result.data.appeals) } : result;
    },
    () => [guildId, debouncedFilters],
    null,
  );
  const appeals = $derived(res.data?.appeals ?? null);
  const hasMore = $derived(res.data?.hasMore ?? false);

  $effect(() => {
    void guildId;
    void debouncedFilters;
    expanded = null;
    comment = "";
    moreError = "";
    return () => { moreController?.abort(); moreController = null; };
  });

  const more = () => {
    moreError = "";
    moreController?.abort();
    const controller = new AbortController();
    moreController = controller;
    void moreAction.run(async () => {
      const result = await loadPage(appeals?.length ?? 0, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.ok) { moreError = result.error; return; }
      const rows = result.data.appeals;
      res.setData(current => toPage([...(current?.appeals ?? []), ...rows], rows.length >= 100));
    }).finally(() => { if (moreController === controller) moreController = null; });
  };

  const review = (row: AppealDto, action: string) => {
    const submittedComment = comment;
    return panelAction.run(
      () => apiJson<{ appeal?: { status: string }; notified?: boolean; reversal?: { failed: boolean; label: string } }>(
        guildEndpoint(guildId, `appeals/${row.id}`), "POST", { action, comment: submittedComment.trim() || undefined }, "Не удалось изменить статус апелляции.",
      ),
      data => {
        const label = appealStatusMeta[data.appeal?.status ?? ""]?.label.ru ?? action;
        const dmNote = data.notified === false ? " · личное сообщение пользователю не доставлено" : "";
        const revNote = data.reversal ? ` · ${data.reversal.failed ? "Снять не удалось" : "Снят"}: ${data.reversal.label}.` : "";
        const failed = Boolean(data.reversal?.failed);
        if (comment === submittedComment) comment = "";
        expanded = null;
        return {
          message: data.reversal
            ? `Апелляция #${row.number}: «${label}».${revNote}${dmNote}`
            : `Апелляция #${row.number} переведена в «${label}».${dmNote}`,
          ...(failed ? { tone: "warn" as const } : {}),
        };
      },
      res.reload,
    );
  };

  const setFilters = (patch: Partial<typeof filters>) => { filters = { ...filters, ...patch }; };

  const tryReview = async (row: AppealDto, action: string, prompt: string, confirmLabel: string, tone?: "danger") => {
    if (!(await confirmAction(prompt, confirmLabel, tone))) return;
    void review(row, action);
  };
</script>

<section class="panel-stack">
  <article class="card settings-card">
    <div class="appeals-filters">
      <label>Статус
        <Select
          value={filters.status}
          onChange={status => setFilters({ status })}
          ariaLabel="Статус апелляции"
          options={[{ value: "all", label: "Все" }, ...Object.entries(appealStatusMeta).map(([key, meta]) => ({ value: key, label: meta.label.ru }))]}
        />
      </label>
      <label>Пользователь (ID)
        <input value={filters.userId} placeholder="ID в Discord" oninput={e => setFilters({ userId: e.currentTarget.value })} />
      </label>
      <label>Рассмотрел (ID)
        <input value={filters.moderatorId} placeholder="ID модератора" oninput={e => setFilters({ moderatorId: e.currentTarget.value })} />
      </label>
      <label>Создана с
        <input type="date" value={filters.from} oninput={e => setFilters({ from: e.currentTarget.value })} />
      </label>
      <label>Создана по
        <input type="date" value={filters.to} oninput={e => setFilters({ to: e.currentTarget.value })} />
      </label>
    </div>
    <p class="hint">При смене статуса пользователь получает личное сообщение с комментарием.</p>
  </article>
  <article class="card appeal-list">
    <SettingsGate error={res.error} loaded={!res.loading} onRetry={res.reload} empty={appeals?.length === 0} emptyText="Апелляций не найдено">
      {#each appeals ?? [] as row (row.id)}
        {const meta = $derived(appealStatusMeta[row.status] ?? { label: { ru: row.status }, tone: "" })}
        {const activeAppeal = $derived(row.status === "pending" || row.status === "reviewing")}
        <div class="appeal-item">
          <button type="button" class="appeal-toggle" disabled={panelAction.busy} onclick={() => { expanded = expanded === row.id ? null : row.id; comment = ""; }} aria-expanded={expanded === row.id}>
            <span class="appeal-head">
              <strong>#{row.number}</strong>
              <StatusPill tone={meta.tone}>{meta.label.ru}</StatusPill>
            </span>
            <span class="appeal-user">
              {#if row.userName}<strong title={row.userName}>{row.userName}</strong>{/if}
              <small title={row.userId}>{row.userId}</small>
            </span>
            <span class="appeal-punishment">{punishmentLabel("ru", row.type)} · {(row.punishmentReason ?? row.reason).slice(0, 60)}</span>
            <time datetime={new Date(row.createdAt).toISOString()}>{formatTime(row.createdAt)}</time>
            <span class="appeal-expand" aria-hidden="true">{expanded === row.id ? "▲" : "▼"}</span>
          </button>
          {#if expanded === row.id}
            <div class="appeal-detail">
              <div class="appeal-grid">
                <div>
                  <span class="field-label">Пользователь</span>
                  <p>{#if row.userName}<strong>{row.userName}</strong> · {/if}<code>{row.userId}</code></p>
                </div>
                <div>
                  <span class="field-label">Текст пользователя</span>
                  <p>{row.reason}</p>
                </div>
                <div>
                  <span class="field-label">Наказание</span>
                  <p>{punishmentLabel("ru", row.type)} — {row.punishmentReason ?? "причина не указана"} · <time datetime={new Date(row.punishmentCreatedAt).toISOString()}>{formatTime(row.punishmentCreatedAt)}</time></p>
                </div>
                {#if row.reviewedBy}
                  <div>
                    <span class="field-label">Рассмотрел</span>
                    <p>{#if row.reviewerName}<strong>{row.reviewerName}</strong> · {/if}{row.reviewedBy}{row.reviewedAt ? ` · ${formatTime(row.reviewedAt)}` : ""}</p>
                  </div>
                {/if}
                {#if row.moderatorComment}
                  <div>
                    <span class="field-label">Комментарий модератора</span>
                    <p>{row.moderatorComment}</p>
                  </div>
                {/if}
              </div>
              {#if activeAppeal}
                <div class="appeal-actions">
                  <label class="appeal-comment">Комментарий модератора
                    <textarea rows={3} maxlength={500} value={comment} placeholder="Будет отправлен пользователю в личные сообщения" oninput={e => { comment = e.currentTarget.value; }}></textarea>
                  </label>
                  <div class="appeal-buttons">
                    {#if row.status === "pending"}
                      <button type="button" class="btn secondary" disabled={panelAction.busy} onclick={() => void review(row, "reviewing")}>Взять в работу</button>
                    {/if}
                    <button type="button" class="btn success" disabled={panelAction.busy} onclick={() => void tryReview(row, "approved", "Одобрить апелляцию и снять наказание в Discord?", "Одобрить")}>Одобрить</button>
                    <button type="button" class="btn danger" disabled={panelAction.busy} onclick={() => void tryReview(row, "rejected", "Отклонить апелляцию?", "Отклонить", "danger")}>Отклонить</button>
                    <button type="button" class="btn secondary" disabled={panelAction.busy} onclick={() => void tryReview(row, "closed", "Закрыть апелляцию без изменения наказания?", "Закрыть")}>Закрыть</button>
                  </div>
                </div>
              {:else}
                <p class="muted">Апелляция завершена — её статус больше нельзя изменить.</p>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
      {#if moreError}<p class="error-note" role="alert">⚠ {moreError}</p>{/if}
      {#if appeals && hasMore}
        <button type="button" class="btn secondary" disabled={moreAction.busy} onclick={more}>{moreAction.busy ? "Загружаем…" : "Показать ещё"}</button>
      {/if}
    </SettingsGate>
  </article>
</section>
