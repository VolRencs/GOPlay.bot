"use client";

import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { buttonColorOptionsList, type EmbedDto, type EmbedSendingDto, type EmbedsGetDto, type Role, type RolePanelRowDto, type SavedRolePanel, type ServerEmoji } from "./types.ts";
import { roleStyleLabels } from "../../lib/labels.ts";
import { DEFAULT_NOTIFY_TEMPLATE, SELECT_OPTION_LIMIT } from "../../lib/constants.ts";
import { ROLE_MODES, type RoleMode } from "../../contracts/roles.ts";
import { CardHeader, confirmAction, confirmDiscard, EmojiPicker, SaveButton, SectionError, Select, ToggleRow } from "./ui.tsx";
import { formatTime } from "../../lib/format.ts";
import { apiGet, apiJson, apiSend } from "./api.ts";
import { useApiResource, usePanelAction } from "./hooks.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.tsx";
import { stableJson } from "../../lib/json.ts";
import { guildEndpoint } from "#contracts/dashboard.ts";

type PanelOptionInput = { roleId: string; label: string; emoji: string; buttonColor: string };
const defaultPanelOption = { roleId: "", label: "", emoji: "", buttonColor: "primary" };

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
  const [panelId, setPanelId] = useState<number | undefined>();
  const [sendingId, setSendingId] = useState("");
  const [options, setOptions] = useState<PanelOptionInput[]>([defaultPanelOption]);
  const [style, setStyle] = useState<"buttons" | "select" | "reaction">("buttons");
  const [limit, setLimit] = useState(0);
  const [mode, setMode] = useState("toggle");
  const [notify, setNotify] = useState(true);
  const [template, setTemplate] = useState(DEFAULT_NOTIFY_TEMPLATE);
  const snapshot = (panel?: number, sending = "", opts: PanelOptionInput[] = [defaultPanelOption], panelStyle = "buttons", roleLimit = 0, roleMode = "toggle", notifyEnabled = true, notifyTemplate = DEFAULT_NOTIFY_TEMPLATE) =>
    stableJson({ panel, sending, opts, panelStyle, roleLimit, roleMode, notifyEnabled, notifyTemplate });
  const [savedSnapshot, setSavedSnapshot] = useState(() => snapshot());
  const currentSnapshotRef = useRef("");
  currentSnapshotRef.current = snapshot(panelId, sendingId, options, style, limit, mode, notify, template);

  const updateOption = (index: number, change: Partial<PanelOptionInput>) => setOptions(options.with(index, { ...options[index]!, ...change }));

  type PanelDraft = { panelId: number | undefined; sendingId: string; options: PanelOptionInput[]; style: typeof style; limit: number; mode: string; notify: boolean; template: string };
  const applyDraft = (draft: PanelDraft) => {
    setPanelId(draft.panelId);
    setSendingId(draft.sendingId);
    setOptions(draft.options);
    setStyle(draft.style);
    setLimit(draft.limit);
    setMode(draft.mode);
    setNotify(draft.notify);
    setTemplate(draft.template);
  };

  async function edit(panel: SavedRolePanel) {
    if (!(await confirmDiscard(dirty))) return;
    const matched = sendings.find(s => s.channelId === panel.channelId && s.messageId === panel.messageId);
    const nextOptions = panel.options.length ? panel.options.map(o => ({ roleId: o.roleId, label: o.label ?? "", emoji: o.emoji ?? "", buttonColor: o.buttonColor ?? "primary" })) : [defaultPanelOption];
    const nextSending = matched ? String(matched.id) : "";
    applyDraft({ panelId: panel.id, sendingId: nextSending, options: nextOptions, style: panel.style, limit: panel.roleLimit, mode: panel.roleMode, notify: panel.notifyEnabled, template: panel.notifyTemplate });
    setSavedSnapshot(snapshot(panel.id, nextSending, nextOptions, panel.style, panel.roleLimit, panel.roleMode, panel.notifyEnabled, panel.notifyTemplate));
  }

  async function reset(force = false) {
    if (!force && !(await confirmDiscard(dirty))) return;
    applyDraft({ panelId: undefined, sendingId: "", options: [defaultPanelOption], style: "buttons", limit: 0, mode: "toggle", notify: true, template: DEFAULT_NOTIFY_TEMPLATE });
    setSavedSnapshot(snapshot());
  }

  function restoreSaved() {
    try {
      const saved = JSON.parse(savedSnapshot) as {
        panel?: number; sending: string; opts: PanelOptionInput[]; panelStyle: typeof style;
        roleLimit: number; roleMode: string; notifyEnabled: boolean; notifyTemplate: string;
      };
      applyDraft({ panelId: saved.panel, sendingId: saved.sending, options: saved.opts, style: saved.panelStyle, limit: saved.roleLimit, mode: saved.roleMode, notify: saved.notifyEnabled, template: saved.notifyTemplate });
    } catch { void reset(true); }
  }

  async function remove(panel: SavedRolePanel) {
    if (!(await confirmAction(`Удалить панель «${panel.title}»? Бот постарается снять кнопки и реакции с сообщения в Discord.`, "Удалить"))) return;
    await run(
      () => apiSend<{ warning?: string }>(guildEndpoint(guildId, `roles?id=${panel.id}`), { method: "DELETE" }, "Не удалось удалить панель."),
      data => {
        void reset(true);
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
    const requestSnapshot = currentSnapshotRef.current;
    const ok = await run(
      () => apiJson<{ panelId?: number }>(guildEndpoint(guildId, "roles"), "POST", { panelId, embedId: sending.embedId, channelId: sending.channelId, messageId: sending.messageId, style, roleLimit: limit, roleMode: mode, notifyEnabled: notify, notifyTemplate: template, options }, "Не удалось сохранить панель."),
      data => {
        if (currentSnapshotRef.current !== requestSnapshot) return undefined;
        const nextPanelId = panelId ?? data.panelId;
        if (nextPanelId) setPanelId(nextPanelId);
        setSavedSnapshot(snapshot(nextPanelId, sendingId, options, style, limit, mode, notify, template));
        return report ? { message: panelId ? "Панель самовыдачи обновлена." : "Панель самовыдачи сохранена." } : undefined;
      },
      reload,
    );
    return ok === true;
  }

  const dirty = snapshot(panelId, sendingId, options, style, limit, mode, notify, template) !== savedSnapshot;
  useRegisterChanges("roles", { dirty, save: publish, discard: restoreSaved });

  if (error) return <SectionError message={error} onRetry={reload}/>;
  if (loading && !panels.length) return <p className="muted">Загрузка панелей…</p>;

  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader title="Панели самовыдачи" note={`${panels.length} панелей`}
          action={<SaveButton saving={busy} disabled={!dirty || !roles.length} onClick={() => void publish()} label={panelId ? "Сохранить изменения" : "Сохранить панель"}/>}/>
      </article>
      <div className="workbench">
        <aside className="card workbench-list">
          <div className="workbench-side-head">
            <span className="field-label">Панели</span>
            <button type="button" className="btn secondary small" onClick={() => void reset()}>Новая</button>
          </div>
          {panels.length ? panels.map(panel => (
            <div className={`workbench-item${panelId === panel.id ? " active" : ""}`} key={panel.id}>
              <button type="button" className="workbench-item-main" onClick={() => void edit(panel)}>
                <strong>{panel.title}</strong>
                <small>{roleStyleLabels[panel.style]} · {panel.options.length} ролей</small>
              </button>
              <button type="button" className="btn danger small icon-only" disabled={busy} onClick={() => void remove(panel)} aria-label={`Удалить панель ${panel.title}`}><Trash2 size={14}/></button>
            </div>
          )) : <p className="muted">Панелей пока нет.</p>}
        </aside>
        <article className="card workbench-editor">
          <div className="workbench-editor-head">
            <h2>{panelId ? "Редактирование панели" : "Новая панель самовыдачи"}</h2>
            {panelId && <button type="button" className="btn secondary small" disabled={busy} onClick={() => void reset()}>Новая</button>}
          </div>
          <div className="workbench-editor-body is-simple">
            <div className="rule-config">
              <label>Отправленное сообщение<Select
                value={sendingId}
                onChange={setSendingId}
                ariaLabel="Отправленное сообщение"
                placeholder="Выберите сообщение"
                options={[{ value: "", label: "Выберите сообщение" }, ...sendings.map(s => {
                  const embed = embeds.find(e => e.id === s.embedId);
                  const ch = channels.find(c => c.id === s.channelId);
                  return { value: String(s.id), label: `${embed?.name ?? "Embed"} · #${ch?.name ?? s.channelId} · ${formatTime(s.sentAt)}` };
                })]}/></label>
              <label>Тип<Select
                value={style}
                onChange={value => setStyle(value as typeof style)}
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
                      onRemove={() => setOptions(options.filter((_, n) => n !== index))}
                      removable={options.length > 1}
                    />
                  ))}
                </div>
                <button type="button" className="btn secondary" disabled={options.length >= SELECT_OPTION_LIMIT} onClick={() => setOptions([...options, defaultPanelOption])}>Добавить роль</button>
              </div>
              <label>Лимит ролей: {limit || "без лимита"}<input type="range" min="0" max="25" value={limit} onChange={e => setLimit(Number(e.target.value))} aria-label="Лимит ролей"/></label>
              <label>Режим<Select
                value={mode}
                onChange={setMode}
                ariaLabel="Режим выдачи"
                options={[{ value: "toggle", label: "Переключить" }, { value: "add", label: "Выдать" }, { value: "remove", label: "Забрать" }]}/></label>
              <ToggleRow label="Уведомлять пользователя" checked={notify} onChange={setNotify}/>
              {notify && <label>Текст уведомления<input value={template} onChange={e => setTemplate(e.target.value)}/></label>}
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
