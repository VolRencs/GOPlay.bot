<script lang="ts">
  import { AUDIT_SECTIONS } from "#lib/labels.ts";
  import { apiGet } from "./api.ts";
  import { createPagedResource } from "./state.svelte.ts";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import Select from "./ui/Select.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import { formatTime } from "../../lib/format.ts";
  import { useDashboard } from "./state.svelte.ts";
  import { guildEndpoint, type AuditListDto } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  let section = $state("all");
  const setSection = (value: string) => { section = value; };
  const auditParams = (offset: number) => {
    const params = new URLSearchParams({ limit: "50", offset: String(offset) });
    if (section !== "all") params.set("section", section);
    return params;
  };
  const fetchAudit = (offset: number, signal?: AbortSignal) =>
    apiGet<AuditListDto>(guildEndpoint(guildId, `audit?${auditParams(offset)}`), signal);
  const res = createPagedResource<AuditListDto["entries"][number]>({
    deps: () => [guildId, section],
    load: async (offset, signal) => {
      const result = await fetchAudit(offset, signal);
      if (!result.ok) return result;
      return { ok: true, data: { items: result.data.entries, total: result.data.total, hasMore: offset + result.data.entries.length < result.data.total } };
    },
    onMoreError: dash.fail,
  });
  const entries = $derived(res.items);
  const total = $derived(res.total);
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
      {#if entries && res.hasMore}
        <button type="button" class="btn secondary" disabled={res.busyMore} onclick={res.loadMore}>
          {res.busyMore ? "Загружаем…" : `Показать ещё (${entries.length} из ${total})`}
        </button>
      {/if}
    </SettingsGate>
  </article>
</section>
