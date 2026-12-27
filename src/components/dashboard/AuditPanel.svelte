<script lang="ts">
  import { AUDIT_SECTIONS } from "#lib/audit-sections.ts";
  import { apiGet } from "./api.ts";
  import { createApiResource } from "./hooks.svelte.ts";
  import AsyncContent from "./ui/AsyncContent.svelte";
  import CardHeader from "./ui/CardHeader.svelte";
  import Select from "./ui/Select.svelte";
  import { formatTime } from "../../lib/format.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { guildEndpoint, type AuditListDto } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  let section = $state("all");
  let loadingMore = $state(false);
  const setSection = (value: string) => { section = value; };
  let generation = 0;
  let moreController: AbortController | null = null;

  const auditParams = (offset: number) => {
    const params = new URLSearchParams({ limit: "50", offset: String(offset) });
    if (section !== "all") params.set("section", section);
    return params;
  };

  const res = createApiResource<AuditListDto | null>(
    signal => apiGet<AuditListDto>(guildEndpoint(guildId, `audit?${auditParams(0)}`), signal),
    () => [guildId, section],
    null,
  );
  const entries = $derived(res.data?.entries ?? null);
  const total = $derived(res.data?.total ?? 0);

  $effect(() => {
    void guildId;
    void section;
    generation++;
    loadingMore = false;
    moreController?.abort();
    moreController = null;
    return () => { moreController?.abort(); };
  });

  async function loadMore() {
    const gen = generation;
    moreController?.abort();
    const controller = new AbortController();
    moreController = controller;
    loadingMore = true;
    try {
      const page = await apiGet<AuditListDto>(guildEndpoint(guildId, `audit?${auditParams(entries?.length ?? 0)}`), controller.signal);
      if (controller.signal.aborted || gen !== generation) return;
      if (!page.ok) { dash.fail(page.error); return; }
      res.setData(value => value ? { entries: [...value.entries, ...page.data.entries], total: page.data.total } : page.data);
    } finally {
      if (moreController === controller) moreController = null;
      if (gen === generation) loadingMore = false;
    }
  }
</script>

<section class="panel-stack">
  <article class="card settings-card">
    <CardHeader title="История изменений панели" note={total ? `${total} записей` : undefined}>
      {#snippet action()}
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
      {/snippet}
    </CardHeader>
  </article>
  <article class="card audit-list">
    <AsyncContent loading={res.loading} error={res.error} onRetry={res.reload} empty={entries?.length === 0} emptyText="Изменений ещё не было">
      {#each entries ?? [] as entry (entry.id)}
        <div class="audit-item">
          <time datetime={new Date(entry.createdAt).toISOString()}>{formatTime(entry.createdAt)}</time>
          <span class="audit-user">{entry.userName}</span>
          <span class="pill pill-info">{entry.section}</span>
          <p>{entry.summary}</p>
        </div>
      {/each}
      {#if entries && entries.length < total}
        <button type="button" class="btn secondary" disabled={loadingMore} onclick={() => void loadMore()}>
          {loadingMore ? "Загружаем…" : `Показать ещё (${entries.length} из ${total})`}
        </button>
      {/if}
    </AsyncContent>
  </article>
</section>
