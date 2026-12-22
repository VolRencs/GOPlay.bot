"use client";

import { useEffect, useRef, useState } from "react";
import { appealStatusMeta, punishmentLabel } from "#lib/labels.ts";
import type { AppealsListDto, AppealDto } from "#contracts/appeals.ts";
import { AsyncContent, confirmAction, CardHeader, Select } from "./ui.tsx";
import { useAsyncAction } from "./actions.ts";
import { formatTime } from "../../lib/format.ts";
import { apiGet, apiJson } from "./api.ts";
import { usePanelAction } from "./hooks.ts";
import { useDashboard } from "./DashboardContext.tsx";
import { guildEndpoint } from "#contracts/dashboard.ts";

export function AppealsPanel() {
  const { guildId, notify, fail } = useDashboard();
  const [appeals,setAppeals]=useState<AppealDto[]|null>(null),[filters,setFilters]=useState({status:"all",userId:"",moderatorId:"",from:"",to:""}),[expanded,setExpanded]=useState<number|null>(null),[comment,setComment]=useState("");
  const [error, setError] = useState("");
  const [moreError, setMoreError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const loadGen = useRef(0);
  const [debouncedFilters, setDebouncedFilters] = useState(filters);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedFilters(filters), 300);
    return () => clearTimeout(timer);
  }, [filters]);
  const { busy, run } = usePanelAction({ onDone: notify, onError: fail });
  const { busy: moreBusy, run: runMore } = useAsyncAction();
  const query=(nextOffset:number, f = debouncedFilters)=>{const params=new URLSearchParams({status:f.status,limit:"100",offset:String(nextOffset)});if(f.userId.trim())params.set("userId",f.userId.trim());if(f.moderatorId.trim())params.set("moderatorId",f.moderatorId.trim());if(f.from)params.set("from",String(new Date(`${f.from}T00:00:00`).getTime()));if(f.to)params.set("to",String(new Date(`${f.to}T23:59:59`).getTime()));return params;};
  const loadPage=(nextOffset:number, signal?: AbortSignal, f = debouncedFilters)=>apiGet<AppealsListDto>(guildEndpoint(guildId, `appeals?${query(nextOffset, f)}`), signal);
  useEffect(()=>{if(!guildId)return;let active=true;const controller=new AbortController();const gen=++loadGen.current;setAppeals(null);setError("");setMoreError("");setExpanded(null);setComment("");setHasMore(false);void loadPage(0, controller.signal).then(result=>{if(!active||gen!==loadGen.current)return;if(!result.ok){setError(result.error);setAppeals([]);return;}const rows=result.data.appeals;setAppeals(rows);setHasMore(rows.length>=100);});return()=>{active=false;controller.abort();};},[guildId,debouncedFilters,refresh]);
  const more=()=>{const gen=loadGen.current;setMoreError("");void runMore(async()=>{const result=await loadPage(appeals?.length ?? 0);if(gen!==loadGen.current)return;if(!result.ok){setMoreError(result.error);return;}const rows=result.data.appeals;if(!rows.length){setHasMore(false);return;}setAppeals(value=>[...(value??[]),...rows]);setHasMore(rows.length>=100);});};
  const review=(row:AppealDto,action:string)=>{const submittedComment=comment;return run(
    () => apiJson<{appeal?:{status:string};notified?:boolean;reversal?:{failed:boolean;label:string}}>(guildEndpoint(guildId, `appeals/${row.id}`),"POST",{action,comment:submittedComment.trim()||undefined},"Не удалось изменить статус апелляции."),
    data => {
      const label=appealStatusMeta[data.appeal?.status ?? ""]?.label.ru??action;const dmNote=data.notified===false?" · личное сообщение пользователю не доставлено":"";const revNote=data.reversal?` · ${data.reversal.failed?"Снять не удалось":"Снят"}: ${data.reversal.label}.`:"";const failed = Boolean(data.reversal?.failed);
      setComment(current => current === submittedComment ? "" : current);
      setExpanded(null);
      return { message: data.reversal
        ? `Апелляция #${row.number}: «${label}».${revNote}${dmNote}`
        : `Апелляция #${row.number} переведена в «${label}».${dmNote}`, ...(failed ? { tone: "warn" as const } : {}) };
    },
    () => setRefresh(value => value + 1),
  );};

  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader title="Апелляции на наказания" muted="При смене статуса пользователь получает личное сообщение с комментарием."/>
      </article>
      <article className="card settings-card">
        <div className="appeals-filters">
          <label>Статус
            <Select value={filters.status} onChange={status=>setFilters({...filters,status})} ariaLabel="Статус апелляции" options={[{value:"all",label:"Все"},...Object.entries(appealStatusMeta).map(([key,meta])=>({value:key,label:meta.label.ru}))]}/>
          </label>
          <label>Пользователь (ID)
            <input value={filters.userId} placeholder="ID в Discord" onChange={e=>setFilters({...filters,userId:e.target.value})}/>
          </label>
          <label>Рассмотрел (ID)
            <input value={filters.moderatorId} placeholder="ID модератора" onChange={e=>setFilters({...filters,moderatorId:e.target.value})}/>
          </label>
          <label>Создана с
            <input type="date" value={filters.from} onChange={e=>setFilters({...filters,from:e.target.value})}/>
          </label>
          <label>Создана по
            <input type="date" value={filters.to} onChange={e=>setFilters({...filters,to:e.target.value})}/>
          </label>
        </div>
      </article>
      <article className="card appeal-list">
        <AsyncContent loading={appeals===null && !error} error={error} onRetry={() => setRefresh(value => value + 1)} empty={appeals?.length === 0} emptyText="Апелляций не найдено">
        {appeals?.map(row=>{
          const meta=appealStatusMeta[row.status]??{label:{ru:row.status},tone:""},activeAppeal=row.status==="pending"||row.status==="reviewing";
          return (
            <div className="appeal-item" key={row.id}>
              <button type="button" className="appeal-toggle" disabled={busy} onClick={()=>{setExpanded(expanded===row.id?null:row.id);setComment("");}} aria-expanded={expanded===row.id}>
                <span className="appeal-head">
                  <strong>#{row.number}</strong>
                  <span className={`pill ${meta.tone}`}>{meta.label.ru}</span>
                </span>
                <span className="appeal-user">
                  {row.userName && <strong title={row.userName}>{row.userName}</strong>}
                  <small title={row.userId}>{row.userId}</small>
                </span>
                <span className="appeal-punishment">{punishmentLabel("ru",row.type)} · {(row.punishmentReason??row.reason).slice(0,60)}</span>
                <time dateTime={new Date(row.createdAt).toISOString()}>{formatTime(row.createdAt)}</time>
                <span className="appeal-expand" aria-hidden="true">{expanded===row.id?"▲":"▼"}</span>
              </button>
              {expanded===row.id&&<div className="appeal-detail">
                <div className="appeal-grid">
                  <div>
                    <span className="field-label">Пользователь</span>
                    <p>{row.userName ? <><strong>{row.userName}</strong> · </> : null}<code>{row.userId}</code></p>
                  </div>
                  <div>
                    <span className="field-label">Текст пользователя</span>
                    <p>{row.reason}</p>
                  </div>
                  <div>
                    <span className="field-label">Наказание</span>
                    <p>{punishmentLabel("ru",row.type)} — {row.punishmentReason??"причина не указана"} · <time dateTime={new Date(row.punishmentCreatedAt).toISOString()}>{formatTime(row.punishmentCreatedAt)}</time></p>
                  </div>
                  {row.reviewedBy&&<div>
                    <span className="field-label">Рассмотрел</span>
                    <p>{row.reviewerName ? <><strong>{row.reviewerName}</strong> · </> : null}{row.reviewedBy}{row.reviewedAt?` · ${formatTime(row.reviewedAt)}`:""}</p>
                  </div>}
                  {row.moderatorComment&&<div>
                    <span className="field-label">Комментарий модератора</span>
                    <p>{row.moderatorComment}</p>
                  </div>}
                </div>
                {activeAppeal?<div className="appeal-actions">
                  <label className="appeal-comment">Комментарий модератора
                    <textarea rows={3} maxLength={500} value={comment} placeholder="Будет отправлен пользователю в личные сообщения" onChange={e=>setComment(e.target.value)}/>
                  </label>
                  <div className="appeal-buttons">
                    {row.status==="pending"&&<button type="button" className="btn secondary" disabled={busy} onClick={()=>void review(row,"reviewing")}>Взять в работу</button>}
                    <button type="button" className="btn success" disabled={busy} onClick={()=>void confirmAction("Одобрить апелляцию и снять наказание в Discord?", "Одобрить").then(ok => ok && review(row,"approved"))}>Одобрить</button>
                    <button type="button" className="btn danger" disabled={busy} onClick={()=>void confirmAction("Отклонить апелляцию?", "Отклонить", "danger").then(ok => ok && review(row,"rejected"))}>Отклонить</button>
                    <button type="button" className="btn secondary" disabled={busy} onClick={()=>void confirmAction("Закрыть апелляцию без изменения наказания?", "Закрыть").then(ok => ok && review(row,"closed"))}>Закрыть</button>
                  </div>
                </div>:<p className="muted">Апелляция завершена — её статус больше нельзя изменить.</p>}
              </div>}
            </div>
          );
        })}
        {moreError&&<p className="error-note" role="alert">⚠ {moreError}</p>}
        {appeals&&hasMore&&<button type="button" className="btn secondary" disabled={moreBusy} onClick={more}>{moreBusy?"Загружаем…":"Показать ещё"}</button>}
        </AsyncContent>
      </article>
    </section>
  );
}
