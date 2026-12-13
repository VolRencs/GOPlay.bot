"use client";

import { useRef } from "react";
import { Trash2 } from "lucide-react";
import { buttonColorOptionsList, type EmbedDto, type EmbedSendingDto, type EmbedsGetDto, type Role, type RolePanelRowDto, type SavedRolePanel, type ServerEmoji } from "./types.ts";
import { roleStyleLabels } from "../../lib/labels.ts";
import { DEFAULT_NOTIFY_TEMPLATE, SELECT_OPTION_LIMIT } from "../../lib/constants.ts";
import { ROLE_MODES, type RoleMode } from "../../contracts/roles.ts";
import { CardHeader, confirmAction, confirmDiscard, EmojiPicker, RangeField, SaveButton, SectionError, Select, SettingsSkeleton, ToggleRow, Workbench, WorkbenchEditorBody, WorkbenchItem, WorkbenchSideHead } from "./ui.tsx";
import { formatTime } from "../../lib/format.ts";
import { apiGet, apiJson, apiSend } from "./api.ts";
import { useApiResource, useConfigDraft, usePanelAction } from "./hooks.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.tsx";
import { stableJson } from "../../lib/json.ts";
import { guildEndpoint } from "#contracts/dashboard.ts";

type PanelOptionInput = { roleId: string; label: string; emoji: string; buttonColor: string };
type PanelDraft = { panelId: number | undefined; sendingId: string; options: PanelOptionInput[]; style: "buttons" | "select" | "reaction"; limit: number; mode: string; notify: boolean; template: string };
const defaultPanelOption = { roleId: "", label: "", emoji: "", buttonColor: "primary" };
const emptyPanelDraft = (): PanelDraft => ({ panelId: undefined, sendingId: "", options: [defaultPanelOption], style: "buttons", limit: 0, mode: "toggle", notify: true, template: DEFAULT_NOTIFY_TEMPLATE });

function RoleOptionRow({ option, index, roles, emojis, style, onChange, onRemove, removable }: { option: PanelOptionInput; index: number; roles: Role[]; emojis: ServerEmoji[]; style: "buttons" | "select" | "reaction"; onChange: (change: Partial<PanelOptionInput>) => void; onRemove: () => void; removable: boolean }) {
  return (
    <div className="role-option">
      <label>
        Роль
        <Select
          value={option.roleId}
          onChange={roleId => onChange({ roleId })}
          ariaLabel={`Роль ${index + 1}`}
          placeholder={roles.length ? "Выберите роль" : "Нет доступных ролей"}
          options={roles.map(r => ({ value: r.id, label: r.name }))}/>
      </label>
      {style !== "reaction" && (
        <label>
          Подпись
          <input value={option.label} onChange={e => onChange({ label: e.target.value })} placeholder={style === "buttons" ? "Надпись на кнопке" : "Название пункта"}/>
        </label>
      )}
      <div className="role-emoji-field">
        <span className="field-label">Эмодзи</span>
        <EmojiPicker value={option.emoji} onChange={emoji => onChange({ emoji })} serverEmojis={emojis}/>
      </div>
      {style === "buttons" && (
        <label>
          Цвет кнопки
          <Select value={option.buttonColor} onChange={buttonColor => onChange({ buttonColor })} ariaLabel="Цвет кнопки"
            options={buttonColorOptionsList}/>
        </label>
      )}
      <button type="button" className="btn danger" disabled={!removable} onClick={onRemove} aria-label={`Удалить роль ${index + 1}`}>Удалить</button>
    </div>
  );
}

export function RoleSettings() {
  const { guildId, resources, notify: onDone, fail: onError } = useDashboard();
  const roles = resources?.roles ?? [];
  const emojis = resources?.emojis ?? [];
  const channels = resources?.channels ?? [];
  const { data: { embeds, sendings, panels }, reload, error, loading } = useApiResource(
    async (signal) => {
      const [embedResult, rowsResult] = await Promise.all([
        apiGet<EmbedsGetDto>(guildEndpoint(guildId, "embeds"), signal),
        apiGet<RolePanelRowDto[]>(guildEndpoint(guildId, "roles"), signal),
      ]);
      if (!embedResult.ok) return { ok: false as const, error: embedResult.error };
      if (!rowsResult.ok) return { ok: false as const, error: rowsResult.error };
      const map = new Map<number, SavedRolePanel>();
      for (const row of rowsResult.data) {
        const panel = map.get(row.id) ?? (() => {
          const created: SavedRolePanel = { id: row.id, channelId: row.channelId ?? "", messageId: row.messageId ?? "", title: row.title ?? "", style: row.style === "reaction" || row.style === "select" ? row.style : "buttons", roleLimit: row.roleLimit, roleMode: ROLE_MODES.includes(row.roleMode as RoleMode) ? row.roleMode as RoleMode : "toggle", notifyEnabled: row.notifyEnabled, notifyTemplate: row.notifyTemplate ?? "", options: [] };
          map.set(row.id, created);
          return created;
        })();
        if (row.roleId) panel.options.push({ roleId: row.roleId, label: row.label ?? null, emoji: row.emoji ?? null, buttonColor: row.buttonColor ?? "primary" });
      }
      return { ok: true as const, data: { embeds: embedResult.data.embeds, sendings: embedResult.data.sendings, panels: [...map.values()] } };
    },
    [guildId],
    { embeds: [] as EmbedDto[], sendings: [] as EmbedSendingDto[], panels: [] as SavedRolePanel[] },
  );
  const { busy, run } = usePanelAction({ onDone, onError });
  const draft = useConfigDraft<PanelDraft>(emptyPanelDraft, true);
  const { value: form, dirty } = draft;
  const { panelId, sendingId, options, style, limit, mode, notify, template } = form;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const set = (patch: Partial<PanelDraft>) => draft.setValue(current => ({ ...current, ...patch }));
  const updateOption = (index: number, change: Partial<PanelOptionInput>) => set({ options: options.with(index, { ...options[index]!, ...change }) });

  async function edit(panel: SavedRolePanel) {
    if (!(await confirmDiscard(dirty))) return;
    const matched = sendings.find(s => s.channelId === panel.channelId && s.messageId === panel.messageId);
    const nextOptions = panel.options.length ? panel.options.map(o => ({ roleId: o.roleId, label: o.label ?? "", emoji: o.emoji ?? "", buttonColor: o.buttonColor })) : [defaultPanelOption];
    const nextSending = matched ? String(matched.id) : "";
    draft.commit({ panelId: panel.id, sendingId: nextSending, options: nextOptions, style: panel.style, limit: panel.roleLimit, mode: panel.roleMode, notify: panel.notifyEnabled, template: panel.notifyTemplate });
  }

  async function reset(force = false) {
    if (!force && !(await confirmDiscard(dirty))) return;
    draft.commit(emptyPanelDraft());
  }

  function restoreSaved() {
    draft.reset();
  }

  async function remove(panel: SavedRolePanel) {
    if (!(await confirmAction(`Удалить панель «${panel.title}»? Бот постарается снять кнопки и реакции с сообщения в Discord.`, "Удалить", "danger"))) return;
    await run(
      () => apiSend<{ warning?: string }>(guildEndpoint(guildId, `roles?id=${panel.id}`), { method: "DELETE" }, "Не удалось удалить панель."),
      data => {
        if (draftRef.current.value.panelId === panel.id) void reset(true);
        return { message: data.warning ?? "Панель самовыдачи удалена.", ...(data.warning ? { tone: "warn" as const } : {}) };
      },
      reload,
    );
  }

  async function publish(report = true): Promise<boolean> {
    if (busy) return false;
    const sending = sendings.find(x => x.id === Number(sendingId));
    if (!sending) { onError("Выберите отправленное сообщение."); return false; }
    if (!options.some(o => o.roleId)) { onError("Добавьте хотя бы одну роль."); return false; }
    const requestValue = draftRef.current.value;
    const requestSnapshot = stableJson(requestValue);
    const ok = await run(
      () => apiJson<{ panelId?: number }>(guildEndpoint(guildId, "roles"), "POST", { panelId, embedId: sending.embedId, channelId: sending.channelId, messageId: sending.messageId, style, roleLimit: limit, roleMode: mode, notifyEnabled: notify, notifyTemplate: template, options }, "Не удалось сохранить панель."),
      data => {
        const message = report ? { message: panelId ? "Панель самовыдачи обновлена." : "Панель самовыдачи сохранена." } : undefined;
        if (draftRef.current.value.panelId !== requestValue.panelId) return message;
        const changed = stableJson(draftRef.current.value) !== requestSnapshot;
        const next = { ...requestValue, panelId: requestValue.panelId ?? data.panelId };
        if (!changed && draftRef.current.value === requestValue) {
          draftRef.current.commit(next);
        } else {
          draftRef.current.markSaved(next);
          if (requestValue.panelId === undefined && data.panelId) {
            draftRef.current.setValue(current => current.panelId === undefined ? { ...current, panelId: data.panelId } : current);
          }
        }
        return message;
      },
      reload,
    );
    return ok === true;
  }

  useRegisterChanges("roles", { dirty, save: publish, discard: restoreSaved });

  if (error) return <SectionError message={error} onRetry={reload}/>;
  if (loading && !panels.length) return <SettingsSkeleton label="Загрузка панелей"/>

  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader title="Панели самовыдачи" note={`${panels.length} панелей`}
          action={<SaveButton saving={busy} disabled={!dirty || !roles.length} onClick={() => void publish()} label={panelId ? "Сохранить изменения" : "Сохранить панель"}/>}/>
      </article>
      <Workbench list={<>
        <WorkbenchSideHead label="Панели" action={<button type="button" className="btn secondary small" disabled={busy} onClick={() => void reset()}>Новая</button>}/>
        {panels.length ? panels.map(panel => (
          <WorkbenchItem key={panel.id} active={panelId === panel.id} onClick={() => void edit(panel)} title={panel.title} meta={<>{roleStyleLabels[panel.style]} · {panel.options.length} ролей</>} actions={
            <button type="button" className="btn danger small icon-only" disabled={busy} onClick={() => void remove(panel)} aria-label={`Удалить панель ${panel.title}`}><Trash2 size={14}/></button>
          }/>
        )) : <p className="muted">Панелей пока нет.</p>}
      </>}>
        <article className="card workbench-editor">
          <div className="workbench-editor-head">
            <h2>{panelId ? "Редактирование панели" : "Новая панель самовыдачи"}</h2>
            {panelId && <button type="button" className="btn secondary small" disabled={busy} onClick={() => void reset()}>Новая</button>}
          </div>
          <WorkbenchEditorBody>
              <label>Отправленное сообщение<Select
                value={sendingId}
                onChange={sendingId => set({ sendingId })}
                ariaLabel="Отправленное сообщение"
                placeholder="Выберите сообщение"
                options={[{ value: "", label: "Выберите сообщение" }, ...sendings.map(s => {
                  const embed = embeds.find(e => e.id === s.embedId);
                  const ch = channels.find(c => c.id === s.channelId);
                  return { value: String(s.id), label: `${embed?.name ?? "Embed"} · #${ch?.name ?? s.channelId} · ${formatTime(s.sentAt)}` };
                })]}/></label>
              <label>Тип<Select
                value={style}
                onChange={value => set({ style: value as PanelDraft["style"] })}
                ariaLabel="Тип панели"
                options={[{ value: "buttons", label: "Кнопка" }, { value: "select", label: "Меню выбора" }, { value: "reaction", label: "Реакция" }]}/></label>
              <div className="field-wide">
                <span className="field-label">Роли</span>
                <div className="role-options">
                  {options.map((option, index) => (
                    <RoleOptionRow
                      key={index}
                      option={option}
                      index={index}
                      roles={roles}
                      emojis={emojis}
                      style={style}
                      onChange={change => updateOption(index, change)}
                      onRemove={() => set({ options: options.filter((_, n) => n !== index) })}
                      removable={options.length > 1}
                    />
                  ))}
                </div>
                <button type="button" className="btn secondary" disabled={options.length >= SELECT_OPTION_LIMIT} onClick={() => set({ options: [...options, defaultPanelOption] })}>Добавить роль</button>
              </div>
              <RangeField className="field-wide" label="Лимит ролей" value={limit} min={0} max={SELECT_OPTION_LIMIT}
                formatValue={value => value ? `${value}` : "Без лимита"}
                minLabel="0" maxLabel={String(SELECT_OPTION_LIMIT)}
                hint="Сколько ролей участник может выбрать в этой панели одновременно."
                onChange={value => set({ limit: value })}/>
              <label>Режим<Select
                value={mode}
                onChange={mode => set({ mode })}
                ariaLabel="Режим выдачи"
                options={[{ value: "toggle", label: "Переключить" }, { value: "add", label: "Выдать" }, { value: "remove", label: "Забрать" }]}/></label>
              <ToggleRow label="Уведомлять пользователя" checked={notify} onChange={notify => set({ notify })}/>
              {notify && <label>Текст уведомления<input value={template} onChange={e => set({ template: e.target.value })}/></label>}
          </WorkbenchEditorBody>
        </article>
      </Workbench>
    </section>
  );
}
