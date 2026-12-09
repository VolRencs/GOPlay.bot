"use client";

import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { eventStatusMeta } from "#lib/labels.ts";
import { userRef } from "#lib/format.ts";
import { DEFAULT_EVENT_BUTTONS, type EventButtonStyle, type EventStatus, type RecurrenceFrequency } from "#lib/events/types.ts";
import type { EventListDto, EventListItemDto } from "#contracts/events.ts";
import { buttonColorOptionsList, colorNumberToHex, hexToColorNumber, DEFAULT_ACCENT, type EmbedField, type ServerEmoji } from "./types.ts";
import { CardHeader, channelOptions, clearSessionDraft, confirmAction, confirmDiscard, EmojiPicker, EmbedComposer, NumberField, SaveButton, SectionError, Select, StatusPill, ToggleRow, asBoolean, asFields, asNumber, asString, useSessionDraft, useSessionDraftRestore } from "./ui.tsx";
import { formatTime } from "../../lib/format.ts";
import { apiGet, apiSend } from "./api.ts";
import { useApiResource, useMediaField, usePanelAction } from "./hooks.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.tsx";
import { stableJson } from "../../lib/json.ts";
import { guildEndpoint } from "#contracts/dashboard.ts";

type EventDraft = { channelId: string; scheduledAt: string; maxParticipants: number; registrationEnabled: boolean; waitlistEnabled: boolean; status: EventStatus; eventRoleId: string; reminders: string; recurrenceFreq: RecurrenceFrequency; recurrenceInterval: number; title: string; description: string; color: string; footer: string; timestamp: boolean; thumbnail: string; image: string; fields: EmbedField[]; joinLabel: string; joinEmoji: string; joinStyle: EventButtonStyle; joinEnabled: boolean; leaveLabel: string; leaveEmoji: string; leaveStyle: EventButtonStyle; leaveEnabled: boolean };
const toLocalInput = (ts: number) => new Date(ts - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const defaultEventDraft = (): EventDraft => ({ channelId: "", scheduledAt: toLocalInput(Date.now() + 3_600_000), maxParticipants: 0, registrationEnabled: true, waitlistEnabled: true, status: "scheduled", eventRoleId: "", reminders: "", recurrenceFreq: "none", recurrenceInterval: 7, title: "", description: "", color: DEFAULT_ACCENT, footer: "", timestamp: true, thumbnail: "", image: "", fields: [], joinLabel: DEFAULT_EVENT_BUTTONS[0].label, joinEmoji: DEFAULT_EVENT_BUTTONS[0].emoji, joinStyle: DEFAULT_EVENT_BUTTONS[0].style, joinEnabled: DEFAULT_EVENT_BUTTONS[0].enabled, leaveLabel: DEFAULT_EVENT_BUTTONS[1].label, leaveEmoji: DEFAULT_EVENT_BUTTONS[1].emoji, leaveStyle: DEFAULT_EVENT_BUTTONS[1].style, leaveEnabled: DEFAULT_EVENT_BUTTONS[1].enabled });
const eventSnapshot = (id: string | null, draft: EventDraft) => stableJson({ id, draft });

function ButtonEditor({ title, label, emoji, style, enabled, emojis, onChange }: { title: string; label: string; emoji: string; style: string; enabled: boolean; emojis: ServerEmoji[]; onChange: (change: { label?: string; emoji?: string; style?: string; enabled?: boolean }) => void }) {
  return (
    <div className="event-button-editor">
      <strong>{title}</strong>
      <label>
        Подпись
        <input value={label} maxLength={80} onChange={e => onChange({ label: e.target.value })}/>
      </label>
      <div className="role-emoji-field">
        <span className="field-label">Эмодзи</span>
        <EmojiPicker value={emoji} onChange={emoji => onChange({ emoji })} serverEmojis={emojis}/>
      </div>
      <label>
        Цвет
        <Select value={style} onChange={style => onChange({ style })} ariaLabel="Цвет кнопки"
          options={buttonColorOptionsList}/>
      </label>
      <ToggleRow label="Кнопка видна" checked={enabled} onChange={enabled => onChange({ enabled })}/>
    </div>
  );
}

export function EventsPanel() {
  const { guildId, resources, notify: onDone, fail: onError } = useDashboard();
  const channels = resources?.channels ?? [];
  const roles = resources?.roles ?? [];
  const emojis = resources?.emojis ?? [];
  const { data: events, reload, error, loading } = useApiResource<EventListItemDto[]>(
    signal => apiGet<EventListDto>(guildEndpoint(guildId, "events"), signal).then(result => result.ok
      ? { ok: true as const, data: result.data.events }
      : { ok: false as const, error: result.error }),
    [guildId],
    [],
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EventDraft>(defaultEventDraft);
  const editingIdRef = useRef(editingId);
  editingIdRef.current = editingId;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [savedSnapshot, setSavedSnapshot] = useState(() => eventSnapshot(null, draft));
  const dirty = eventSnapshot(editingId, draft) !== savedSnapshot;
  const { busy, run } = usePanelAction({ onDone, onError });
  const image = useMediaField(draft.image);
  const thumbnail = useMediaField(draft.thumbnail);

  const draftKey = `goplay-draft-event-${guildId}`;
  useSessionDraft(draftKey, Boolean(guildId) && dirty, [editingId, draft], () => ({ editingId, ...draft }));
  useSessionDraftRestore(draftKey, saved => {
    if (!asString(saved.title) && !asString(saved.description)) return;
    setEditingId(asString(saved.editingId) || null);
    setDraft(d => ({
      ...d,
      channelId: asString(saved.channelId, d.channelId),
      scheduledAt: asString(saved.scheduledAt, d.scheduledAt),
      maxParticipants: asNumber(saved.maxParticipants, d.maxParticipants),
      registrationEnabled: asBoolean(saved.registrationEnabled, d.registrationEnabled),
      waitlistEnabled: asBoolean(saved.waitlistEnabled, d.waitlistEnabled),
      status: asString(saved.status, d.status) as EventStatus,
      eventRoleId: asString(saved.eventRoleId),
      reminders: asString(saved.reminders),
      recurrenceFreq: asString(saved.recurrenceFreq, d.recurrenceFreq) as RecurrenceFrequency,
      recurrenceInterval: asNumber(saved.recurrenceInterval, d.recurrenceInterval),
      title: asString(saved.title),
      description: asString(saved.description),
      color: asString(saved.color, DEFAULT_ACCENT),
      footer: asString(saved.footer),
      timestamp: asBoolean(saved.timestamp, false),
      thumbnail: asString(saved.thumbnail),
      image: asString(saved.image),
      fields: asFields(saved.fields),
      joinLabel: asString(saved.joinLabel, d.joinLabel),
      joinEmoji: asString(saved.joinEmoji, d.joinEmoji),
      joinStyle: asString(saved.joinStyle, d.joinStyle) as EventButtonStyle,
      joinEnabled: asBoolean(saved.joinEnabled, true),
      leaveLabel: asString(saved.leaveLabel, d.leaveLabel),
      leaveEmoji: asString(saved.leaveEmoji, d.leaveEmoji),
      leaveStyle: asString(saved.leaveStyle, d.leaveStyle) as EventButtonStyle,
      leaveEnabled: asBoolean(saved.leaveEnabled, true),
    }));
  });

  const editing = events.find(e => e.id === editingId) ?? null;

  async function edit(e: EventListItemDto) {
    if (!(await confirmDiscard(dirty))) return;
    clearSessionDraft(draftKey);
    const join = e.buttons.find(b => b.key === "join"), leave = e.buttons.find(b => b.key === "leave");
    const next: EventDraft = {
      channelId: e.channelId, scheduledAt: toLocalInput(e.scheduledAt), maxParticipants: e.maxParticipants,
      registrationEnabled: e.registrationEnabled, waitlistEnabled: e.waitlistEnabled, status: e.status, eventRoleId: e.eventRoleId ?? "",
      reminders: e.reminders.join(", "), recurrenceFreq: e.recurrence.freq, recurrenceInterval: e.recurrence.interval,
      title: e.embed.title ?? "", description: e.embed.description ?? "", color: colorNumberToHex(e.embed.color), footer: e.embed.footer?.text ?? "", timestamp: Boolean(e.embed.timestamp),
      thumbnail: e.embed.thumbnail?.url ?? "", image: e.embed.image?.url ?? "",
      fields: (e.embed.fields ?? []).map(f => ({ name: f.name, value: f.value, inline: Boolean(f.inline) })),
      joinLabel: join?.label ?? DEFAULT_EVENT_BUTTONS[0].label, joinEmoji: join?.emoji ?? DEFAULT_EVENT_BUTTONS[0].emoji, joinStyle: join?.style ?? DEFAULT_EVENT_BUTTONS[0].style, joinEnabled: join?.enabled ?? true,
      leaveLabel: leave?.label ?? DEFAULT_EVENT_BUTTONS[1].label, leaveEmoji: leave?.emoji ?? DEFAULT_EVENT_BUTTONS[1].emoji, leaveStyle: leave?.style ?? DEFAULT_EVENT_BUTTONS[1].style, leaveEnabled: leave?.enabled ?? true,
    };
    setDraft(next);
    setEditingId(e.id);
    setSavedSnapshot(eventSnapshot(e.id, next));
    image.clear(); thumbnail.clear();
  }

  const reset = async (force = false) => {
    if (!force && !(await confirmDiscard(dirty))) return;
    const next = defaultEventDraft();
    setEditingId(null);
    setDraft(next);
    setSavedSnapshot(eventSnapshot(null, next));
    image.clear(); thumbnail.clear();
    clearSessionDraft(draftKey);
  };

  const restoreSaved = () => {
    try {
      const saved = JSON.parse(savedSnapshot) as { id: string | null; draft: EventDraft };
      setEditingId(saved.id);
      setDraft(saved.draft);
    } catch { void reset(true); return; }
    image.clear(); thumbnail.clear();
    try { sessionStorage.removeItem(draftKey); } catch {  }
  };

  async function save(statusOverride?: EventStatus, report = true): Promise<boolean> {
    if (busy) return false;
    const scheduledMs = new Date(draft.scheduledAt).getTime();
    if (!Number.isFinite(scheduledMs)) { onError("Укажите дату и время события."); return false; }
    if (!draft.channelId) { onError("Выберите канал события."); return false; }
    const requestDraft = draft, requestEditingId = editingId;
    const requestFiles = { image: image.file, thumbnail: thumbnail.file };
    const payload = {
      id: editingId ?? undefined, channelId: draft.channelId, scheduledAt: scheduledMs, maxParticipants: draft.maxParticipants,
      registrationEnabled: draft.registrationEnabled, waitlistEnabled: draft.waitlistEnabled, status: statusOverride ?? draft.status, eventRoleId: draft.eventRoleId || null,
      reminders: draft.reminders.split(",").map(s => Number(s.trim())).filter(v => Number.isInteger(v) && v > 0).slice(0, 10),
      recurrence: { freq: draft.recurrenceFreq, interval: draft.recurrenceInterval },
      payload: { title: draft.title, description: draft.description, color: Number.isFinite(hexToColorNumber(draft.color)) ? hexToColorNumber(draft.color) : undefined, footer: { text: draft.footer }, thumbnail: { url: draft.thumbnail }, image: { url: draft.image }, fields: draft.fields.filter(f => f.name.trim() && f.value.trim()).map(f => ({ name: f.name, value: f.value, inline: f.inline })), timestamp: draft.timestamp },
      buttons: [
        { key: "join", label: draft.joinLabel, emoji: draft.joinEmoji, style: draft.joinStyle, enabled: draft.joinEnabled, order: 1 },
        { key: "leave", label: draft.leaveLabel, emoji: draft.leaveEmoji, style: draft.leaveStyle, enabled: draft.leaveEnabled, order: 2 },
      ],
    };
    const form = new FormData();
    form.set("data", JSON.stringify(payload));
    if (thumbnail.file) form.set("thumbnailFile", thumbnail.file);
    if (image.file) form.set("imageFile", image.file);
    const ok = await run(
      () => apiSend<{ warning?: string; id?: string }>(guildEndpoint(guildId, "events"), { method: "POST", body: form }, "Не удалось сохранить событие."),
      data => {
        if (requestEditingId !== editingIdRef.current || stableJson(requestDraft) !== stableJson(draftRef.current)
          || image.file !== requestFiles.image || thumbnail.file !== requestFiles.thumbnail) return undefined;
        const nextId = requestEditingId ?? data.id ?? null;
        if (!requestEditingId && data.id) setEditingId(data.id);
        setDraft(d => ({ ...d, status: statusOverride ?? d.status }));
        setSavedSnapshot(eventSnapshot(nextId, { ...requestDraft, status: statusOverride ?? requestDraft.status }));
        clearSessionDraft(draftKey);
        const okMessage = statusOverride ? `Событие переведено в «${eventStatusMeta[statusOverride]?.label.ru ?? statusOverride}».` : requestEditingId ? "Событие обновлено." : "Событие создано.";
        return report ? { message: data.warning ?? okMessage, ...(data.warning ? { tone: "warn" as const } : {}) } : undefined;
      },
      reload,
    );
    return ok === true;
  }

  useRegisterChanges("events", { dirty, save: report => save(undefined, report), discard: restoreSaved });

  async function remove(e: EventListItemDto) {
    if (!(await confirmAction(`Удалить событие «${e.embed.title ?? "без названия"}»? Сообщение в Discord тоже будет удалено.`, "Удалить"))) return;
    await run(
      () => apiSend<{ warning?: string }>(guildEndpoint(guildId, `events?id=${e.id}`), { method: "DELETE" }, "Не удалось удалить событие."),
      data => {
        void reset(true);
        return { message: data.warning ?? "Событие удалено.", ...(data.warning ? { tone: "warn" as const } : {}) };
      },
      reload,
    );
  }

  async function removeParticipant(e: EventListItemDto, userId: string) {
    if (!(await confirmAction(`Удалить участника ${userId} из события?`, "Удалить"))) return;
    await run(
      () => apiSend<{ promotedUserId?: string }>(guildEndpoint(guildId, `events?id=${e.id}&participant=${userId}`), { method: "DELETE" }, "Не удалось удалить участника."),
      data => ({ message: data.promotedUserId ? `Участник удалён, ${userRef(data.promotedUserId)} переведён из очереди.` : "Участник удалён." }),
      reload,
    );
  }

  const set = (change: Partial<EventDraft>) => setDraft(d => ({ ...d, ...change }));
  const clearImage = () => { set({ image: "" }); image.clear(); };
  const clearThumbnail = () => { set({ thumbnail: "" }); thumbnail.clear(); };
  const setButton = (base: "join" | "leave") => (change: { label?: string; emoji?: string; style?: string; enabled?: boolean }) => {
    const keyed = Object.fromEntries(Object.entries(change).map(([k, v]) => [`${base}${k.charAt(0).toUpperCase()}${k.slice(1)}`, v])) as Partial<EventDraft>;
    set(keyed);
  };

  if (error) return <SectionError message={error} onRetry={reload}/>;
  if (loading && !events.length) return <p className="muted">Загрузка событий…</p>;

  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader title="События" note={`${events.length}`}
          action={<SaveButton saving={busy} disabled={!dirty} onClick={() => void save()} label={editingId ? "Сохранить изменения" : "Создать событие"}/>}/>
      </article>

      <div className="workbench">
        <aside className="card workbench-list">
          <div className="workbench-side-head">
            <span className="field-label">События</span>
            <button type="button" className="btn secondary small" onClick={() => void reset()}>Новое</button>
          </div>
          {events.length ? events.map(e => {
            const ch = channels.find(c => c.id === e.channelId);
            const meta = eventStatusMeta[e.status];
            return (
              <div className={`workbench-item${editingId === e.id ? " active" : ""}`} key={e.id}>
                <button type="button" className="workbench-item-main" onClick={() => void edit(e)}>
                  <strong>{e.embed.title ?? "Без названия"}</strong>
                  <small><StatusPill tone={meta?.tone ?? ""}>{meta?.label.ru ?? e.status}</StatusPill> · {formatTime(e.scheduledAt)} · #{ch?.name ?? e.channelId}</small>
                </button>
                <button type="button" className="btn danger small icon-only" disabled={busy} onClick={() => void remove(e)} aria-label={`Удалить ${e.embed.title ?? "событие"}`}><Trash2 size={13}/></button>
              </div>
            );
          }) : <p className="muted">Событий пока нет.</p>}
        </aside>

        <section className="card workbench-editor">
          <div className="workbench-editor-head">
            <h2>{editingId ? "Редактирование события" : "Новое событие"}</h2>
            <div className="row-actions">
              {editingId && <button type="button" className="btn success small" disabled={busy} onClick={() => void save("live")}>Начать сейчас</button>}
              {editingId && <button type="button" className="btn danger small" disabled={busy} onClick={() => void confirmAction("Завершить событие? Запись и кнопки будут отключены.", "Завершить").then(ok => ok && save("completed"))}>Завершить</button>}
            </div>
          </div>
          <div className="workbench-editor-body is-simple">
            <div className="rule-config">
              <div className="compact-form-grid field-wide">
                <label>Канал<Select value={draft.channelId} onChange={channelId => set({ channelId })} ariaLabel="Канал события" options={channelOptions(channels, "Выберите канал")}/></label>
                <label>Дата и время<input type="datetime-local" value={draft.scheduledAt} onChange={e => set({ scheduledAt: e.target.value })}/></label>
                <NumberField label="Лимит участников" hint="(0 — без лимита)" min={0} max={100000} value={draft.maxParticipants} onChange={maxParticipants => set({ maxParticipants: Math.max(0, Math.min(100000, maxParticipants || 0)) })}/>
                <label>Роль события (необязательно)<Select value={draft.eventRoleId} onChange={eventRoleId => set({ eventRoleId })} ariaLabel="Роль события"
                  options={[{ value: "", label: "Без роли" }, ...roles.map(r => ({ value: r.id, label: r.name }))]}/></label>
                <label>Напоминания, минуты через запятую<input value={draft.reminders} placeholder="60, 1440, 10080" onChange={e => set({ reminders: e.target.value })}/></label>
                <label>Повторение<Select
                  value={draft.recurrenceFreq}
                  onChange={recurrenceFreq => set({ recurrenceFreq: recurrenceFreq as RecurrenceFrequency })}
                  ariaLabel="Повторение"
                  options={[
                    { value: "none", label: "Без повторения" },
                    { value: "daily", label: "Каждый день" },
                    { value: "weekly", label: "Каждую неделю" },
                    { value: "biweekly", label: "Раз в две недели" },
                    { value: "custom", label: "Свой интервал" },
                  ]}/></label>
                {draft.recurrenceFreq === "custom" && (
                  <NumberField label="Интервал, дней" min={1} max={365} value={draft.recurrenceInterval} onChange={recurrenceInterval => set({ recurrenceInterval: Math.max(1, Math.min(365, recurrenceInterval || 1)) })}/>
                )}
              </div>
              <ToggleRow className="field-wide" label="Регистрация открыта" checked={draft.registrationEnabled} onChange={registrationEnabled => set({ registrationEnabled })}/>
              <ToggleRow className="field-wide" label="Очередь, когда места закончились" checked={draft.waitlistEnabled} onChange={waitlistEnabled => set({ waitlistEnabled })}/>
              <div className="field-wide"><EmbedComposer
                color={draft.color}
                onColorChange={color => set({ color })}
                value={draft}
                onChange={patch => set(patch)}
                image={{ file: image.file, preview: image.preview, saved: Boolean(draft.image), inputRef: image.inputRef, onPick: image.setFile, onClear: clearImage }}
                thumbnail={{ file: thumbnail.file, preview: thumbnail.preview, saved: Boolean(draft.thumbnail), inputRef: thumbnail.inputRef, onPick: thumbnail.setFile, onClear: clearThumbnail }}
                timestamp={{ checked: draft.timestamp, onChange: timestamp => set({ timestamp }) }}
              /></div>
              <div className="event-buttons-grid field-wide">
                <ButtonEditor title="Кнопка «Участвовать»" label={draft.joinLabel} emoji={draft.joinEmoji} style={draft.joinStyle} enabled={draft.joinEnabled} emojis={emojis} onChange={setButton("join")}/>
                <ButtonEditor title="Кнопка «Отказаться»" label={draft.leaveLabel} emoji={draft.leaveEmoji} style={draft.leaveStyle} enabled={draft.leaveEnabled} emojis={emojis} onChange={setButton("leave")}/>
              </div>
              {editing && (
                <details className="settings-details field-wide">
                  <summary>Участники ({editing.counts.joined}{editing.maxParticipants > 0 ? ` / ${editing.maxParticipants}` : ""}{editing.counts.waitlist > 0 ? ` +${editing.counts.waitlist}` : ""})</summary>
                  {editing.participants.length ? (
                    <div className="event-participants">
                      {editing.participants.map(p => (
                        <div className={`event-participant${p.waitlist ? " waitlist" : ""}`} key={p.userId}>
                          <div className="event-participant-main">
                            <div className="event-participant-head">
                              <span className="event-participant-name" title={p.userId}>{p.name ?? (p.userId.length > 14 ? `${p.userId.slice(0, 6)}…${p.userId.slice(-4)}` : p.userId)}</span>
                              {p.waitlist && <span className="pill pill-err">В очереди</span>}
                            </div>
                            <time className="muted">{formatTime(p.joinedAt)}</time>
                          </div>
                          <button type="button" className="btn danger small" disabled={busy} onClick={() => void removeParticipant(editing, p.userId)}>Удалить</button>
                        </div>
                      ))}
                    </div>
                  ) : <p className="muted">Пока никто не записан.</p>}
                  {editing.stats && (
                    <div className="event-stats">
                      <h3>Итоги события</h3>
                      <div className="event-stats-grid">
                        <span>Записалось<strong>{String(editing.stats.registered ?? "—")}</strong></span>
                        <span>Участников<strong>{String(editing.stats.participants ?? "—")}</strong></span>
                        <span>В очереди<strong>{String(editing.stats.waitlist ?? "—")}</strong></span>
                        <span>Лимит<strong>{String(editing.stats.maxParticipants ?? "—")}</strong></span>
                        <span>Началось<strong>{typeof editing.stats.startedAt === "number" ? formatTime(editing.stats.startedAt) : "—"}</strong></span>
                        <span>Завершено<strong>{typeof editing.stats.completedAt === "number" ? formatTime(editing.stats.completedAt) : "—"}</strong></span>
                      </div>
                    </div>
                  )}
                </details>
              )}
            </div>
          </div>
        </section>
      </div>
    </section>
  );
}
