"use client";

import { useEffect, useRef, useState } from "react";
import { cleanupTargetsM } from "#lib/labels.ts";
import { AUDIT_SECTIONS } from "#lib/audit-sections.ts";
import { apiGet, apiJson } from "./api.ts";
import { useApiResource, usePanelAction } from "./hooks.ts";
import { AsyncContent, CardHeader, confirmAction, Select } from "./ui.tsx";
import { formatTime } from "../../lib/format.ts";
import { useDashboard } from "./DashboardContext.tsx";
import { guildEndpoint, type AuditListDto } from "#contracts/dashboard.ts";

export function DashboardAuditLog() {
  const { guildId, fail } = useDashboard();
  const [section, setSection] = useState("all");
  const [loadingMore, setLoadingMore] = useState(false);
  const genRef = useRef(0);
  const auditParams = (offset: number) => {
    const params = new URLSearchParams({ limit: "50", offset: String(offset) });
    if (section !== "all") params.set("section", section);
    return params;
  };
  const { data, setData, error, loading, reload } = useApiResource<AuditListDto | null>(
    signal => apiGet<AuditListDto>(guildEndpoint(guildId, `audit?${auditParams(0)}`), signal),
    [guildId, section],
    null,
  );
  const entries = data?.entries ?? null;
  const total = data?.total ?? 0;
  useEffect(() => { genRef.current++; setLoadingMore(false); }, [guildId, section]);
  async function loadMore() {
    const gen = genRef.current;
    setLoadingMore(true);
    try {
      const page = await apiGet<AuditListDto>(guildEndpoint(guildId, `audit?${auditParams(entries?.length ?? 0)}`));
      if (gen !== genRef.current) return;
      if (!page.ok) { fail(page.error); return; }
      setData(value => value ? { entries: [...value.entries, ...page.data.entries], total: page.data.total } : page.data);
    } finally { if (gen === genRef.current) setLoadingMore(false); }
  }
  return <section className="panel-stack"><article className="card settings-card">
      <CardHeader title="История изменений панели" note={total ? `${total} записей` : undefined}
        action={<div className="audit-filter"><label>Раздел
          <Select value={section} onChange={setSection} ariaLabel="Раздел журнала"
            options={[{ value: "all", label: "Все разделы" }, ...AUDIT_SECTIONS.map(section => ({ value: section, label: section }))]}/>
        </label></div>}/>
    </article><article className="card audit-list"><AsyncContent loading={loading} error={error} onRetry={reload} empty={entries?.length === 0} emptyText="Изменений ещё не было"><>{entries?.map(entry => <div className="audit-item" key={entry.id}><time dateTime={new Date(entry.createdAt).toISOString()}>{formatTime(entry.createdAt)}</time><span className="audit-user">{entry.userName}</span><span className="pill pill-info">{entry.section}</span><p>{entry.summary}</p></div>)}{entries && entries.length < total && <button type="button" className="btn secondary" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Загружаем…" : `Показать ещё (${entries.length} из ${total})`}</button>}</></AsyncContent></article></section>;
}

export function ServerDataCleanup() {
  const { guildId, notify, fail } = useDashboard();
  const { busy, run } = usePanelAction({ onDone: notify, onError: fail });
  const [active, setActive] = useState<string | null>(null);
  const runCleanup = async (target: (typeof cleanupTargetsM)[number]) => {
    if (!(await confirmAction(target.confirm.ru, "Очистить", "danger"))) return;
    setActive(target.key);
    try {
      await run(
        () => apiJson<{ removed?: number; warning?: string }>(guildEndpoint(guildId, "cleanup"), "POST", { target: target.key }, "Не удалось очистить данные."),
        data => {
          const removedCount = data.removed ?? 0;
          const warning = data.warning ? ` ${data.warning}` : "";
          return { message: `${target.done.ru}${removedCount ? ` Удалено записей: ${removedCount}.` : ""}${target.key === "audit" ? " Запись об очистке останется в журнале." : ""}${warning}`, ...(data.warning ? { tone: "warn" as const } : {}) };
        },
      );
    } finally {
      setActive(null);
    }
  };
  return (
    <article className="card settings-card">
      <CardHeader title="Очистка данных сервера"/>
      <div className="cleanup-list">
        {cleanupTargetsM.map(target => (
          <div className="cleanup-item" key={target.key}>
            <div>
              <strong>{target.label.ru}</strong>
              <p className="muted">{target.description.ru}</p>
            </div>
            <button type="button" className="btn danger" disabled={busy} onClick={() => void runCleanup(target)}>{active === target.key ? "Очищаем…" : "Очистить"}</button>
          </div>
        ))}
      </div>
    </article>
  );
}
