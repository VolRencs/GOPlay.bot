<script lang="ts">
  import { AUDIT_SECTIONS } from "#lib/labels.ts";
  import { apiGet } from "./api.ts";
  import { createAsyncAction } from "./actions.svelte.ts";
  import { createApiResource } from "./hooks.svelte.ts";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import Select from "./ui/Select.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import { formatTime } from "../../lib/format.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { guildEndpoint, type AuditListDto } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  let section = $state("all");
  const setSection = (value: string) => { section = value; };
  let moreController: AbortController | null = null;
  const moreAction = createAsyncAction();

  const auditParams = (offset: number) => {
    const params = new URLSearchParams({ limit: "50", offset: String(offset) });
    if (section !== "all") params.set("section", section);
    return params;
  };
  const fetchAudit = (offset: number, signal?: AbortSignal) =>
    apiGet<AuditListDto>(guildEndpoint(guildId, `audit?${auditParams(offset)}`), signal);

  const res = createApiResource<AuditListDto | null>(signal => fetchAudit(0, signal), () => [guildId, section], null);
  const entries = $derived(res.data?.entries ?? null);
  const total = $derived(res.data?.total ?? 0);

  $effect(() => {
    void guildId;
    void section;
    return () => { moreController?.abort(); moreController = null; };
  });

  const loadMore = () => {
    moreController?.abort();
    const controller = new AbortController();
    moreController = controller;
    void moreAction.run(async () => {
      const page = await fetchAudit(entries?.length ?? 0, controller.signal);
      if (controller.signal.aborted) return;
      if (!page.ok) { dash.fail(page.error); return; }
      res.setData(value => value ? { entries: [...value.entries, ...page.data.entries], total: page.data.total } : page.data);
    }).finally(() => { if (moreController === controller) moreController = null; });
  };
</script>

<section class="panel-stack">
  <article class="card audit-list">
    <div class="audit-toolbar">
      <div class="audit-filter">
        <label>Раздел
          <Select
            value={section}
            onChange={setSection}
            ariaLabel="Раздел журнала"
            options={[{ value: "all", label: "Все разделы" }, ...AUDIT_SECTIONS.map(section => ({ value: section, label: section }))]}
          />
        </label>
      </div>
      {#if total}<span class="muted">{total} записей</span>{/if}
    </div>
    <SettingsGate error={res.error} loaded={!res.loading} onRetry={res.reload} empty={entries?.length === 0} emptyText="Изменений ещё не было">
      {#each entries ?? [] as entry (entry.id)}
        <div class="audit-item">
          <time datetime={new Date(entry.createdAt).toISOString()}>{formatTime(entry.createdAt)}</time>
          <span class="audit-user">{entry.userName}</span>
          <StatusPill tone="pill-info">{entry.section}</StatusPill>
          <p>{entry.summary}</p>
        </div>
      {/each}
      {#if entries && entries.length < total}
        <button type="button" class="btn secondary" disabled={moreAction.busy} onclick={loadMore}>
          {moreAction.busy ? "Загружаем…" : `Показать ещё (${entries.length} из ${total})`}
        </button>
      {/if}
    </SettingsGate>
  </article>
</section>
