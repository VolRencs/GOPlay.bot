"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { eventStatusMeta } from "#lib/labels.ts";
import { userRef } from "#lib/format.ts";
import { DEFAULT_EVENT_BUTTONS, MAX_PARTICIPANTS_LIMIT, MAX_RECURRENCE_INTERVAL_DAYS, type EventButtonStyle, type EventStatus, type RecurrenceFrequency } from "#lib/events/types.ts";
import type { EventListDto, EventListItemDto } from "#contracts/events.ts";
import { buttonColorOptionsList, colorNumberToHex, hexToColorNumber, DEFAULT_ACCENT, type EmbedField, type ServerEmoji } from "./types.ts";
import { CardHeader, channelOptions, clearSessionDraft, confirmAction, confirmDiscard, EmojiField, EmbedComposer, NumberField, SaveButton, SectionError, Select, SettingsSkeleton, StatusPill, ToggleList, ToggleRow, asBoolean, asFields, asNumber, asString, useSessionDraft, useSessionDraftRestore, Workbench, WorkbenchEditorBody, WorkbenchItem, WorkbenchSideHead } from "./ui.tsx";
import { formatTime } from "../../lib/format.ts";
import { apiGet, apiSend } from "./api.ts";
import { useApiResource, useConfigDraft, useMediaField, usePanelAction } from "./hooks.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.tsx";
import { stableJson } from "../../lib/json.ts";
import { guildEndpoint } from "#contracts/dashboard.ts";

type EventDraft = { channelId: string; scheduledAt: string; maxParticipants: number; registrationEnabled: boolean; waitlistEnabled: boolean; status: EventStatus; eventRoleId: string; reminders: string; recurrenceFreq: RecurrenceFrequency; recurrenceInterval: number; title: string; description: string; color: string; footer: string; timestamp: boolean; thumbnail: string; image: string; fields: EmbedField[]; joinLabel: string; joinEmoji: string; joinStyle: EventButtonStyle; joinEnabled: boolean; leaveLabel: string; leaveEmoji: string; leaveStyle: EventButtonStyle; leaveEnabled: boolean };
type EventFormState = { editingId: string | null; draft: EventDraft };
const [JOIN_DEFAULT, LEAVE_DEFAULT] = DEFAULT_EVENT_BUTTONS;
const parseReminderInput = (value: string) => value.split(",").map(part => Number(part.trim())).filter(part => Number.isInteger(part) && part > 0).slice(0, 10);
const nonEmptyFields = (fields: EmbedField[]) => fields.filter(field => field.name.trim() && field.value.trim());
const toLocalInput = (ts: number) => {
  const date = new Date(ts);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const defaultEventDraft = (): EventDraft => ({ channelId: "", scheduledAt: toLocalInput(Date.now() + 3_600_000), maxParticipants: 0, registrationEnabled: true, waitlistEnabled: true, status: "scheduled", eventRoleId: "", reminders: "", recurrenceFreq: "none", recurrenceInterval: 7, title: "", description: "", color: DEFAULT_ACCENT, footer: "", timestamp: true, thumbnail: "", image: "", fields: [], joinLabel: JOIN_DEFAULT.label, joinEmoji: JOIN_DEFAULT.emoji, joinStyle: JOIN_DEFAULT.style, joinEnabled: JOIN_DEFAULT.enabled, leaveLabel: LEAVE_DEFAULT.label, leaveEmoji: LEAVE_DEFAULT.emoji, leaveStyle: LEAVE_DEFAULT.style, leaveEnabled: LEAVE_DEFAULT.enabled });
const emptyEventForm = (): EventFormState => ({ editingId: null, draft: defaultEventDraft() });

function ButtonEditor({ title, label, emoji, style, enabled, emojis, onChange }: { title: string; label: string; emoji: string; style: string; enabled: boolean; emojis: ServerEmoji[]; onChange: (change: { label?: string; emoji?: string; style?: string; enabled?: boolean }) => void }) {
  return (
    <div className="event-button-editor">
      <strong>{title}</strong>
      <label>
        Подпись
        <input value={label} maxLength={80} onChange={e => onChange({ label: e.target.value })}/>
      </label>
      <EmojiField value={emoji} onChange={emoji => onChange({ emoji })} serverEmojis={emojis}/>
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
  const pageSize = 50;
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [collected, setCollected] = useState<EventListItemDto[]>([]);
  const { data: page, reload: reloadPage, error, loading } = useApiResource<EventListDto | null>(
    signal => apiGet<EventListDto>(`${guildEndpoint(guildId, "events")}?limit=${pageSize}&offset=${offset}`, signal),
    [guildId, offset],
    null,
  );
  const events = offset === 0 ? (page?.events ?? collected) : collected;
  useEffect(() => {
    if (!page) return;
    setTotal(page.total);
    if (offset > 0 && page.events.length === 0 && page.total <= offset) {
      setOffset(Math.max(0, offset - pageSize));
      return;
    }
    setCollected(current => offset === 0 ? page.events : [...current.slice(0, offset), ...page.events]);
  }, [page, offset]);
  const config = useConfigDraft<EventFormState>(emptyEventForm, true);
  const { editingId, draft } = config.value;
  const configRef = useRef(config);
  configRef.current = config;
  const formDirty = config.dirty;
  const { busy, run } = usePanelAction({ onDone, onError });
  const reloadEvents = () => {
    if (offset === 0) reloadPage();
    else setOffset(0);
  };
  const image = useMediaField(draft.image);
  const thumbnail = useMediaField(draft.thumbnail);
  const dirty = formDirty || Boolean(image.file || thumbnail.file);

  const draftKey = `goplay-draft-event-${guildId}`;
  useSessionDraft(draftKey, Boolean(guildId) && dirty, [editingId, draft], () => ({ editingId, ...draft }));
  useSessionDraftRestore(draftKey, saved => {
    if (!Object.keys(saved).some(key => key !== "editingId")) return;
    config.setValue(current => ({
      editingId: asString(saved.editingId) || null,
      draft: {
        ...current.draft,
        channelId: asString(saved.channelId, current.draft.channelId),
        scheduledAt: asString(saved.scheduledAt, current.draft.scheduledAt),
        maxParticipants: asNumber(saved.maxParticipants, current.draft.maxParticipants),
        registrationEnabled: asBoolean(saved.registrationEnabled, current.draft.registrationEnabled),
        waitlistEnabled: asBoolean(saved.waitlistEnabled, current.draft.waitlistEnabled),
        status: asString(saved.status, current.draft.status) as EventStatus,
        eventRoleId: asString(saved.eventRoleId),
        reminders: asString(saved.reminders),
        recurrenceFreq: asString(saved.recurrenceFreq, current.draft.recurrenceFreq) as RecurrenceFrequency,
        recurrenceInterval: asNumber(saved.recurrenceInterval, current.draft.recurrenceInterval),
        title: asString(saved.title),
        description: asString(saved.description),
        color: asString(saved.color, DEFAULT_ACCENT),
        footer: asString(saved.footer),
        timestamp: asBoolean(saved.timestamp, false),
        thumbnail: asString(saved.thumbnail),
        image: asString(saved.image),
        fields: asFields(saved.fields),
        joinLabel: asString(saved.joinLabel, current.draft.joinLabel),
        joinEmoji: asString(saved.joinEmoji, current.draft.joinEmoji),
        joinStyle: asString(saved.joinStyle, current.draft.joinStyle) as EventButtonStyle,
        joinEnabled: asBoolean(saved.joinEnabled, true),
        leaveLabel: asString(saved.leaveLabel, current.draft.leaveLabel),
        leaveEmoji: asString(saved.leaveEmoji, current.draft.leaveEmoji),
        leaveStyle: asString(saved.leaveStyle, current.draft.leaveStyle) as EventButtonStyle,
        leaveEnabled: asBoolean(saved.leaveEnabled, true),
      },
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
      joinLabel: join?.label ?? JOIN_DEFAULT.label, joinEmoji: join?.emoji ?? JOIN_DEFAULT.emoji, joinStyle: join?.style ?? JOIN_DEFAULT.style, joinEnabled: join?.enabled ?? true,
      leaveLabel: leave?.label ?? LEAVE_DEFAULT.label, leaveEmoji: leave?.emoji ?? LEAVE_DEFAULT.emoji, leaveStyle: leave?.style ?? LEAVE_DEFAULT.style, leaveEnabled: leave?.enabled ?? true,
    };
    config.commit({ editingId: e.id, draft: next });
    image.clear(); thumbnail.clear();
  }

  const reset = async (force = false) => {
    if (!force && !(await confirmDiscard(dirty))) return;
    config.commit(emptyEventForm());
    image.clear(); thumbnail.clear();
    clearSessionDraft(draftKey);
  };

  const restoreSaved = () => {
    config.reset();
    image.clear(); thumbnail.clear();
    clearSessionDraft(draftKey);
  };

  async function save(statusOverride?: EventStatus, report = true): Promise<boolean> {
    if (busy) return false;
    const scheduledMs = new Date(draft.scheduledAt).getTime();
    if (!Number.isFinite(scheduledMs)) { onError("Укажите дату и время события."); return false; }
    if (!draft.channelId) { onError("Выберите канал события."); return false; }
    const request = configRef.current.value;
    const requestDraft = request.draft, requestEditingId = request.editingId;
    const requestFiles = { image: image.file, thumbnail: thumbnail.file };
    const payload = {
      id: editingId ?? undefined, channelId: draft.channelId, scheduledAt: scheduledMs, maxParticipants: draft.maxParticipants,
      registrationEnabled: draft.registrationEnabled, waitlistEnabled: draft.waitlistEnabled, status: statusOverride ?? draft.status, eventRoleId: draft.eventRoleId || null,
      reminders: parseReminderInput(draft.reminders),
      recurrence: { freq: draft.recurrenceFreq, interval: draft.recurrenceInterval },
      payload: { title: draft.title, description: draft.description, color: hexToColorNumber(draft.color), footer: { text: draft.footer }, thumbnail: { url: draft.thumbnail }, image: { url: draft.image }, fields: nonEmptyFields(draft.fields).map(f => ({ name: f.name, value: f.value, inline: f.inline })), timestamp: draft.timestamp },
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
      () => apiSend<{ warning?: string; id?: string; image?: string; thumbnail?: string }>(guildEndpoint(guildId, "events"), { method: "POST", body: form }, "Не удалось сохранить событие."),
      data => {
        const okMessage = statusOverride ? `Событие переведено в «${eventStatusMeta[statusOverride]?.label.ru ?? statusOverride}».` : requestEditingId ? "Событие обновлено." : "Событие создано.";
        const message = report ? { message: data.warning ?? okMessage, ...(data.warning ? { tone: "warn" as const } : {}) } : undefined;
        const currentValue = configRef.current.value;
        if (currentValue.editingId !== requestEditingId) return message;
        const contentChanged = stableJson(currentValue.draft) !== stableJson(requestDraft);
        const filesChanged = image.fileRef.current !== requestFiles.image || thumbnail.fileRef.current !== requestFiles.thumbnail;
        const nextState = {
          editingId: requestEditingId ?? data.id ?? null,
          draft: {
            ...requestDraft,
            reminders: parseReminderInput(requestDraft.reminders).join(", "),
            fields: nonEmptyFields(requestDraft.fields),
            ...(data.image !== undefined ? { image: data.image } : {}),
            ...(data.thumbnail !== undefined ? { thumbnail: data.thumbnail } : {}),
            status: statusOverride ?? requestDraft.status,
          },
        };
        if (!contentChanged && !filesChanged && currentValue === request) {
          configRef.current.commit(nextState);
        } else {
          configRef.current.markSaved(nextState);
          configRef.current.setValue(current => {
            if (current.editingId !== requestEditingId) return current;
            const patch: Partial<EventDraft> = {};
            if (statusOverride) patch.status = statusOverride;
            if (current.draft.image === requestDraft.image && image.fileRef.current === requestFiles.image && data.image !== undefined) patch.image = data.image;
            if (current.draft.thumbnail === requestDraft.thumbnail && thumbnail.fileRef.current === requestFiles.thumbnail && data.thumbnail !== undefined) patch.thumbnail = data.thumbnail;
            if (requestEditingId === null && data.id) return { editingId: data.id, draft: { ...current.draft, ...patch } };
            return Object.keys(patch).length ? { ...current, draft: { ...current.draft, ...patch } } : current;
          });
        }
        if (image.fileRef.current === requestFiles.image) image.clear();
        if (thumbnail.fileRef.current === requestFiles.thumbnail) thumbnail.clear();
        if (!contentChanged && !filesChanged) clearSessionDraft(draftKey);
        return message;
      },
      reloadEvents,
    );
    return ok === true;
  }

  useRegisterChanges("events", { dirty, save: report => save(undefined, report), discard: restoreSaved });

  async function remove(e: EventListItemDto) {
    if (!(await confirmAction(`Удалить событие «${e.embed.title ?? "без названия"}»? Сообщение в Discord тоже будет удалено.`, "Удалить", "danger"))) return;
    await run(
      () => apiSend<{ warning?: string }>(guildEndpoint(guildId, `events?id=${e.id}`), { method: "DELETE" }, "Не удалось удалить событие."),
      data => {
        if (configRef.current.value.editingId === e.id) void reset(true);
        return { message: data.warning ?? "Событие удалено.", ...(data.warning ? { tone: "warn" as const } : {}) };
      },
      reloadEvents,
    );
  }

  async function removeParticipant(e: EventListItemDto, userId: string) {
    if (!(await confirmAction(`Удалить участника ${userId} из события?`, "Удалить", "danger"))) return;
    await run(
      () => apiSend<{ promotedUserId?: string; warning?: string }>(guildEndpoint(guildId, `events?id=${e.id}&participant=${userId}`), { method: "DELETE" }, "Не удалось удалить участника."),
      data => {
        const message = data.promotedUserId ? `Участник удалён, ${userRef(data.promotedUserId)} переведён из очереди.` : "Участник удалён.";
        return { message: data.warning ? `${message} ${data.warning}` : message, ...(data.warning ? { tone: "warn" as const } : {}) };
      },
      reloadEvents,
    );
  }

  const set = (change: Partial<EventDraft>) => config.setValue(current => ({ ...current, draft: { ...current.draft, ...change } }));
  const clearImage = () => { set({ image: "" }); image.clear(); };
  const clearThumbnail = () => { set({ thumbnail: "" }); thumbnail.clear(); };
  const setButton = (base: "join" | "leave") => (change: { label?: string; emoji?: string; style?: string; enabled?: boolean }) => {
    const keyed = Object.fromEntries(Object.entries(change).map(([k, v]) => [`${base}${k.charAt(0).toUpperCase()}${k.slice(1)}`, v])) as Partial<EventDraft>;
    set(keyed);
  };

  if (error && !events.length) return <SectionError message={error} onRetry={reloadPage}/>;
  if (loading && !events.length) return <SettingsSkeleton label="Загрузка событий"/>

  return (
    <section className="panel-stack">
      {error && <div className="card settings-card" role="alert"><p className="error-note">⚠ {error}</p><button type="button" className="btn secondary small" onClick={reloadPage}>Повторить</button></div>}
      <article className="card settings-card">
        <CardHeader title="События" note={total > events.length ? `${events.length} из ${total}` : `${events.length}`}
          action={<SaveButton saving={busy} disabled={!dirty} onClick={() => void save()} label={editingId ? "Сохранить изменения" : "Создать событие"}/>}/>
      </article>

      <Workbench list={<>
        <WorkbenchSideHead label="События" action={<button type="button" className="btn secondary small" disabled={busy} onClick={() => void reset()}>Новое</button>}/>
        {events.length ? events.map(e => {
          const ch = channels.find(c => c.id === e.channelId);
          const meta = eventStatusMeta[e.status];
          return (
            <WorkbenchItem key={e.id} active={editingId === e.id} onClick={() => void edit(e)} title={e.embed.title ?? "Без названия"} meta={<><StatusPill tone={meta?.tone ?? ""}>{meta?.label.ru ?? e.status}</StatusPill> · {formatTime(e.scheduledAt)} · #{ch?.name ?? e.channelId}</>} actions={
              <button type="button" className="btn danger small icon-only" disabled={busy} onClick={() => void remove(e)} aria-label={`Удалить ${e.embed.title ?? "событие"}`}><Trash2 size={13}/></button>
            }/>
          );
        }) : <p className="muted">Событий пока нет.</p>}
        {events.length < total && (
          <button type="button" className="btn secondary small" disabled={loading} onClick={() => setOffset(events.length)}>
            {loading ? "Загружаем…" : `Показать ещё (${total - events.length})`}
          </button>
        )}
      </>}>
        <section className="card workbench-editor">
          <div className="workbench-editor-head">
            <h2>{editingId ? "Редактирование события" : "Новое событие"}</h2>
            <div className="row-actions">
              {editingId && <button type="button" className="btn success small" disabled={busy} onClick={() => void save("live")}>Начать сейчас</button>}
              {editingId && <button type="button" className="btn danger small" disabled={busy} onClick={() => void confirmAction("Завершить событие? Запись и кнопки будут отключены.", "Завершить", "danger").then(ok => ok && save("completed"))}>Завершить</button>}
            </div>
          </div>
          <WorkbenchEditorBody>
              <div className="settings-field-grid field-wide">
                <label>Канал<Select value={draft.channelId} onChange={channelId => set({ channelId })} ariaLabel="Канал события" options={channelOptions(channels, "Выберите канал")}/></label>
                <label>Дата и время<input type="datetime-local" value={draft.scheduledAt} onChange={e => set({ scheduledAt: e.target.value })}/></label>
                <NumberField label="Лимит участников" hint="(0 — без лимита)" min={0} max={MAX_PARTICIPANTS_LIMIT} value={draft.maxParticipants} onChange={maxParticipants => set({ maxParticipants })}/>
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
                  <NumberField label="Интервал, дней" min={1} max={MAX_RECURRENCE_INTERVAL_DAYS} value={draft.recurrenceInterval} onChange={recurrenceInterval => set({ recurrenceInterval })}/>
                )}
              </div>
              <div className="field-wide">
                <ToggleList label="Регистрация">
                  <ToggleRow label="Регистрация открыта" checked={draft.registrationEnabled} onChange={registrationEnabled => set({ registrationEnabled })}/>
                  <ToggleRow label="Очередь, когда места закончились" checked={draft.waitlistEnabled} onChange={waitlistEnabled => set({ waitlistEnabled })}/>
                </ToggleList>
              </div>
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
          </WorkbenchEditorBody>
        </section>
      </Workbench>
    </section>
  );
}
