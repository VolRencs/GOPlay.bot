<script lang="ts">
  import { untrack } from "svelte";
  import { Trash2 } from "@lucide/svelte";
  import { eventStatusMeta } from "#lib/labels.ts";
  import { userRef } from "#lib/format.ts";
  import { DEFAULT_EVENT_BUTTONS, MAX_PARTICIPANTS_LIMIT, MAX_RECURRENCE_INTERVAL_DAYS, eventStatuses, eventButtonStyles, recurrenceFrequencies, type EventButtonStyle, type EventStatus, type RecurrenceFrequency } from "#lib/events/types.ts";
  import type { EventListDto, EventListItemDto } from "#contracts/events.ts";
  import { buttonColorOptionsList, channelOptions, colorNumberToHex, hexToColorNumber, DEFAULT_ACCENT, type EmbedField } from "./types.ts";
  import { confirmAction, confirmDiscard } from "./ui/confirm.svelte.ts";
  import EmbedComposer from "./ui/EmbedComposer.svelte";
  import EmojiPicker from "./ui/EmojiPicker.svelte";
  import NumberField from "./ui/NumberField.svelte";
  import SaveButton from "./ui/SaveButton.svelte";
  import SectionError from "./ui/SectionError.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsSkeleton from "./ui/SettingsSkeleton.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import ToggleList from "./ui/ToggleList.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import WorkbenchItem from "./ui/WorkbenchItem.svelte";
  import WorkbenchSideHead from "./ui/WorkbenchSideHead.svelte";
  import { asBoolean, asFields, asNumber, asString, clearSessionDraft, createSessionDraft, createSessionDraftRestore } from "./drafts.svelte.ts";
  import { formatTime } from "../../lib/format.ts";
  import { apiGet, apiSend, apiUpload } from "./api.ts";
  import { createApiResource, createConfigDraft, createPanelAction } from "./hooks.svelte.ts";
  import { MediaField, mediaPreview } from "./actions.svelte.ts";
  import { useDashboard, useRegisterChanges } from "./DashboardContext.svelte.ts";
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
const isEventStatus = (value: string): value is EventStatus => (eventStatuses as readonly string[]).includes(value);
const isRecurrenceFrequency = (value: string): value is RecurrenceFrequency => (recurrenceFrequencies as readonly string[]).includes(value);
const isButtonStyle = (value: string): value is EventButtonStyle => (eventButtonStyles as readonly string[]).includes(value);
const isHexColor = (value: string): boolean => /^#[0-9a-f]{6}$/i.test(value);
function eventDraftFromItem(e: EventListItemDto): EventDraft {
  const join = e.buttons.find(b => b.key === "join");
  const leave = e.buttons.find(b => b.key === "leave");
  return {
    channelId: e.channelId, scheduledAt: toLocalInput(e.scheduledAt), maxParticipants: e.maxParticipants,
    registrationEnabled: e.registrationEnabled, waitlistEnabled: e.waitlistEnabled, status: e.status, eventRoleId: e.eventRoleId ?? "",
    reminders: e.reminders.join(", "), recurrenceFreq: e.recurrence.freq, recurrenceInterval: e.recurrence.interval,
    title: e.embed.title ?? "", description: e.embed.description ?? "", color: colorNumberToHex(e.embed.color), footer: e.embed.footer?.text ?? "", timestamp: Boolean(e.embed.timestamp),
    thumbnail: e.embed.thumbnail?.url ?? "", image: e.embed.image?.url ?? "",
    fields: (e.embed.fields ?? []).map(f => ({ name: f.name, value: f.value, inline: Boolean(f.inline) })),
    joinLabel: join?.label ?? JOIN_DEFAULT.label, joinEmoji: join?.emoji ?? JOIN_DEFAULT.emoji, joinStyle: join?.style ?? JOIN_DEFAULT.style, joinEnabled: join?.enabled ?? true,
    leaveLabel: leave?.label ?? LEAVE_DEFAULT.label, leaveEmoji: leave?.emoji ?? LEAVE_DEFAULT.emoji, leaveStyle: leave?.style ?? LEAVE_DEFAULT.style, leaveEnabled: leave?.enabled ?? true,
  };
}

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const resources = $derived(dash.resources);
  const channels = $derived(resources?.channels ?? []);
  const roles = $derived(resources?.roles ?? []);
  const emojis = $derived(resources?.emojis ?? []);
  const pageSize = 50;
  let offset = $state(0);
  let total = $state(0);
  let collected = $state.raw<EventListItemDto[]>([]);
  const eventsUrl = (pageOffset: number) => `${guildEndpoint(guildId, "events")}?limit=${pageSize}&offset=${pageOffset}`;

  const resource = createApiResource<EventListDto | null>(
    signal => apiGet<EventListDto>(eventsUrl(offset), signal),
    () => [guildId, offset],
    null,
  );
  const page = $derived(resource.data);
  const error = $derived(resource.error);
  const loading = $derived(resource.loading);
  const events = $derived(offset === 0 ? (page?.events ?? collected) : collected);

  $effect(() => {
    const currentPage = resource.data;
    if (!currentPage) return;
    untrack(() => {
      total = currentPage.total;
      if (offset > 0 && currentPage.events.length === 0 && currentPage.total <= offset) {
        offset = Math.max(0, offset - pageSize);
        return;
      }
      collected = offset === 0 ? currentPage.events : [...collected.slice(0, offset), ...currentPage.events];
    });
  });

  const config = createConfigDraft<EventFormState>(emptyEventForm, true);
  let pendingBaselineId = $state<string | null>(null);
  const formState = $derived(config.value);
  const editingId = $derived(formState.editingId);
  const draft = $derived(formState.draft);
  const formDirty = $derived(config.dirty);
  const panelAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });

  let reloadGeneration = 0;
  async function reloadEvents(): Promise<void> {
    const generation = ++reloadGeneration;
    if (offset === 0) { resource.reload(); return; }
    const offsets = Array.from({ length: offset / pageSize + 1 }, (_, index) => index * pageSize);
    const results = await Promise.all(offsets.map(pageOffset => apiGet<EventListDto>(eventsUrl(pageOffset))));
    if (generation !== reloadGeneration) return;
    const last = results.at(-1);
    const lastOffset = offsets.at(-1)!;
    if (!last?.ok) { if (last) dash.fail(last.error); return; }
    if (last.data.events.length === 0 && last.data.total <= lastOffset) {
      offset = Math.max(0, lastOffset - pageSize);
      return;
    }
    const unique = new Map<string, EventListItemDto>();
    for (const result of results) {
      if (!result.ok) { dash.fail(result.error); return; }
      for (const event of result.data.events) unique.set(event.id, event);
    }
    collected = [...unique.values()];
    total = last.data.total;
  }
  const image = new MediaField();
  const thumbnail = new MediaField();
  const dirty = $derived(formDirty || Boolean(image.file || thumbnail.file));
  $effect(() => () => { image.dispose(); thumbnail.dispose(); });

  const draftKey = `goplay-draft-event-${dash.guildId}`;
  createSessionDraft(draftKey, () => Boolean(guildId) && dirty, () => [editingId, draft], () => ({ editingId, ...draft }));
  createSessionDraftRestore(draftKey, saved => {
    if (!Object.keys(saved).some(key => key !== "editingId")) return;
    const restoredEditingId = asString(saved.editingId) || null;
    const savedStatus = asString(saved.status, "scheduled");
    const savedFreq = asString(saved.recurrenceFreq, "none");
    const savedJoinStyle = asString(saved.joinStyle, JOIN_DEFAULT.style);
    const savedLeaveStyle = asString(saved.leaveStyle, LEAVE_DEFAULT.style);
    const savedColor = asString(saved.color, DEFAULT_ACCENT);
    config.setValue(current => ({
      editingId: restoredEditingId,
      draft: {
        ...current.draft,
        channelId: asString(saved.channelId, current.draft.channelId),
        scheduledAt: asString(saved.scheduledAt, current.draft.scheduledAt),
        maxParticipants: asNumber(saved.maxParticipants, current.draft.maxParticipants),
        registrationEnabled: asBoolean(saved.registrationEnabled, current.draft.registrationEnabled),
        waitlistEnabled: asBoolean(saved.waitlistEnabled, current.draft.waitlistEnabled),
        status: isEventStatus(savedStatus) ? savedStatus : current.draft.status,
        eventRoleId: asString(saved.eventRoleId),
        reminders: asString(saved.reminders),
        recurrenceFreq: isRecurrenceFrequency(savedFreq) ? savedFreq : current.draft.recurrenceFreq,
        recurrenceInterval: asNumber(saved.recurrenceInterval, current.draft.recurrenceInterval),
        title: asString(saved.title),
        description: asString(saved.description),
        color: isHexColor(savedColor) ? savedColor : current.draft.color,
        footer: asString(saved.footer),
        timestamp: asBoolean(saved.timestamp, false),
        thumbnail: asString(saved.thumbnail),
        image: asString(saved.image),
        fields: asFields(saved.fields),
        joinLabel: asString(saved.joinLabel, current.draft.joinLabel),
        joinEmoji: asString(saved.joinEmoji, current.draft.joinEmoji),
        joinStyle: isButtonStyle(savedJoinStyle) ? savedJoinStyle : current.draft.joinStyle,
        joinEnabled: asBoolean(saved.joinEnabled, true),
        leaveLabel: asString(saved.leaveLabel, current.draft.leaveLabel),
        leaveEmoji: asString(saved.leaveEmoji, current.draft.leaveEmoji),
        leaveStyle: isButtonStyle(savedLeaveStyle) ? savedLeaveStyle : current.draft.leaveStyle,
        leaveEnabled: asBoolean(saved.leaveEnabled, true),
      },
    }));
    if (restoredEditingId) pendingBaselineId = restoredEditingId;
  });

  const editing = $derived(events.find(e => e.id === editingId) ?? null);

  $effect(() => {
    const id = pendingBaselineId;
    if (!id) return;
    if (editingId !== id) { pendingBaselineId = null; return; }
    const item = events.find(e => e.id === id);
    if (!item) return;
    config.markSaved({ editingId: item.id, draft: eventDraftFromItem(item) });
    pendingBaselineId = null;
  });

  async function edit(e: EventListItemDto) {
    if (!(await confirmDiscard(dirty))) return;
    pendingBaselineId = null;
    clearSessionDraft(draftKey);
    config.commit({ editingId: e.id, draft: eventDraftFromItem(e) });
    image.clear(); thumbnail.clear();
  }

  const reset = async (force = false) => {
    if (!force && !(await confirmDiscard(dirty))) return;
    pendingBaselineId = null;
    config.commit(emptyEventForm());
    image.clear(); thumbnail.clear();
    clearSessionDraft(draftKey);
  };

  const restoreSaved = () => {
    pendingBaselineId = null;
    config.reset();
    image.clear(); thumbnail.clear();
    clearSessionDraft(draftKey);
  };

  async function save(statusOverride?: EventStatus, report = true): Promise<boolean> {
    if (panelAction.busy) return false;
    const scheduledMs = new Date(draft.scheduledAt).getTime();
    if (!Number.isFinite(scheduledMs)) { dash.fail("Укажите дату и время события."); return false; }
    if (!draft.channelId) { dash.fail("Выберите канал события."); return false; }
    const request = config.value;
    const requestDraft = request.draft;
    const requestEditingId = request.editingId;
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
    const ok = await panelAction.run(
      () => apiUpload<{ warning?: string; id?: string; image?: string; thumbnail?: string }>(guildEndpoint(guildId, "events"), form, "Не удалось сохранить событие."),
      data => {
        const okMessage = statusOverride ? `Событие переведено в «${eventStatusMeta[statusOverride]?.label.ru ?? statusOverride}».` : requestEditingId ? "Событие обновлено." : "Событие создано.";
        const message = data.warning
          ? { message: data.warning, tone: "warn" as const }
          : report ? { message: okMessage } : undefined;
        const currentValue = config.value;
        if (currentValue.editingId !== requestEditingId) return message;
        const contentChanged = stableJson(currentValue.draft) !== stableJson(requestDraft);
        const filesChanged = image.file !== requestFiles.image || thumbnail.file !== requestFiles.thumbnail;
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
          config.commit(nextState);
        } else {
          config.markSaved(nextState);
          config.setValue(current => {
            if (current.editingId !== requestEditingId) return current;
            const patch: Partial<EventDraft> = {};
            if (statusOverride) patch.status = statusOverride;
            if (current.draft.image === requestDraft.image && image.file === requestFiles.image && data.image !== undefined) patch.image = data.image;
            if (current.draft.thumbnail === requestDraft.thumbnail && thumbnail.file === requestFiles.thumbnail && data.thumbnail !== undefined) patch.thumbnail = data.thumbnail;
            if (requestEditingId === null && data.id) return { editingId: data.id, draft: { ...current.draft, ...patch } };
            return Object.keys(patch).length ? { ...current, draft: { ...current.draft, ...patch } } : current;
          });
        }
        if (image.file === requestFiles.image) image.clear();
        if (thumbnail.file === requestFiles.thumbnail) thumbnail.clear();
        if (!contentChanged && !filesChanged) clearSessionDraft(draftKey);
        return message;
      },
      reloadEvents,
    );
    return ok === true;
  }

  useRegisterChanges("events", () => ({ dirty, save: report => save(undefined, report), discard: restoreSaved }));

  async function remove(e: EventListItemDto) {
    if (!(await confirmAction(`Удалить событие «${e.embed.title ?? "без названия"}»? Сообщение в Discord тоже будет удалено.`, "Удалить", "danger"))) return;
    await panelAction.run(
      () => apiSend<{ warning?: string }>(guildEndpoint(guildId, `events?id=${e.id}`), { method: "DELETE" }, "Не удалось удалить событие."),
      data => {
        if (config.value.editingId === e.id) void reset(true);
        return { message: data.warning ?? "Событие удалено.", ...(data.warning ? { tone: "warn" as const } : {}) };
      },
      reloadEvents,
    );
  }

  async function removeParticipant(e: EventListItemDto, userId: string) {
    if (!(await confirmAction(`Удалить участника ${userId} из события?`, "Удалить", "danger"))) return;
    await panelAction.run(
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
</script>

{#snippet eventButton(title: string, label: string, emoji: string, style: string, enabled: boolean, onChange: (change: { label?: string; emoji?: string; style?: string; enabled?: boolean }) => void)}
  <div class="event-button-editor">
    <strong>{title}</strong>
    <label>
      Подпись
      <input value={label} maxlength={80} oninput={e => onChange({ label: e.currentTarget.value })} />
    </label>
    <EmojiPicker value={emoji} onChange={emoji => onChange({ emoji })} serverEmojis={emojis} />
    <label>
      Цвет
      <Select value={style} onChange={style => onChange({ style })} ariaLabel="Цвет кнопки" options={buttonColorOptionsList} />
    </label>
    <ToggleRow label="Кнопка видна" checked={enabled} onChange={enabled => onChange({ enabled })} />
  </div>
{/snippet}

{#if error && !events.length}
  <SectionError message={error} onRetry={resource.reload} />
{:else if loading && !events.length}
  <SettingsSkeleton label="Загрузка событий" />
{:else}
  <section class="panel-stack">
    {#if error}<div class="card settings-card" role="alert"><p class="error-note">⚠ {error}</p><button type="button" class="btn secondary small" onclick={resource.reload}>Повторить</button></div>{/if}
    <Workbench>
      {#snippet list()}
        <WorkbenchSideHead label={total > events.length ? `События · ${events.length} из ${total}` : `События · ${events.length}`}>
          {#snippet action()}
            <button type="button" class="btn secondary small" disabled={panelAction.busy} onclick={() => void reset()}>Новое</button>
          {/snippet}
        </WorkbenchSideHead>
        {#if events.length}
          {#each events as e (e.id)}
            {const ch = $derived(channels.find(c => c.id === e.channelId))}
            {const statusMeta = $derived(eventStatusMeta[e.status])}
            <WorkbenchItem active={editingId === e.id} onClick={() => void edit(e)}>
              {#snippet title()}{e.embed.title ?? "Без названия"}{/snippet}
              {#snippet meta()}
                <StatusPill tone={statusMeta?.tone ?? ""}>{statusMeta?.label.ru ?? e.status}</StatusPill> · {formatTime(e.scheduledAt)} · #{ch?.name ?? e.channelId}
              {/snippet}
              {#snippet actions()}
                <button type="button" class="btn danger small icon-only" disabled={panelAction.busy} onclick={() => void remove(e)} aria-label={`Удалить ${e.embed.title ?? "событие"}`}><Trash2 size={13} /></button>
              {/snippet}
            </WorkbenchItem>
          {/each}
        {:else}
          <p class="muted">Событий пока нет.</p>
        {/if}
        {#if events.length < total}
          <button type="button" class="btn secondary small" disabled={loading} onclick={() => { offset = events.length; }}>
            {loading ? "Загружаем…" : `Показать ещё (${total - events.length})`}
          </button>
        {/if}
      {/snippet}
      <section class="card workbench-editor">
        <div class="workbench-editor-head">
          <h2>{editingId ? "Редактирование события" : "Новое событие"}</h2>
          <div class="row-actions">
            <SaveButton saving={panelAction.busy} disabled={!dirty} onClick={() => void save()} label={editingId ? "Сохранить изменения" : "Создать событие"} />
            {#if editingId && draft.status === "scheduled"}
              <button type="button" class="btn success small" disabled={panelAction.busy} onclick={() => void save("live")}>Начать сейчас</button>
            {/if}
            {#if editingId && (draft.status === "scheduled" || draft.status === "live")}
              <button type="button" class="btn danger small" disabled={panelAction.busy} onclick={() => void confirmAction("Завершить событие? Запись и кнопки будут отключены.", "Завершить", "danger").then(ok => ok && save("completed"))}>Завершить</button>
            {/if}
          </div>
        </div>
        <div class="workbench-editor-body is-simple">
          <div class="rule-config">
          <div class="settings-field-grid field-wide">
            <label>Канал<Select value={draft.channelId} onChange={channelId => set({ channelId })} ariaLabel="Канал события" options={channelOptions(channels, "Выберите канал")} /></label>
            <label>Дата и время<input type="datetime-local" value={draft.scheduledAt} oninput={e => set({ scheduledAt: e.currentTarget.value })} /></label>
            <NumberField label="Лимит участников" hint="(0 — без лимита)" min={0} max={MAX_PARTICIPANTS_LIMIT} value={draft.maxParticipants} onChange={maxParticipants => set({ maxParticipants })} />
            <label>Роль события (необязательно)<Select value={draft.eventRoleId} onChange={eventRoleId => set({ eventRoleId })} ariaLabel="Роль события" options={[{ value: "", label: "Без роли" }, ...roles.map(r => ({ value: r.id, label: r.name }))]} /></label>
            <label>Напоминания, минуты через запятую<input value={draft.reminders} placeholder="60, 1440, 10080" oninput={e => set({ reminders: e.currentTarget.value })} /></label>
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
              ]}
            /></label>
            {#if draft.recurrenceFreq === "custom"}
              <NumberField label="Интервал, дней" min={1} max={MAX_RECURRENCE_INTERVAL_DAYS} value={draft.recurrenceInterval} onChange={recurrenceInterval => set({ recurrenceInterval })} />
            {/if}
          </div>
          <div class="field-wide">
            <ToggleList label="Регистрация">
              <ToggleRow label="Регистрация открыта" checked={draft.registrationEnabled} onChange={registrationEnabled => set({ registrationEnabled })} />
              <ToggleRow label="Очередь, когда места закончились" checked={draft.waitlistEnabled} onChange={waitlistEnabled => set({ waitlistEnabled })} />
            </ToggleList>
          </div>
          <div class="field-wide">
            <EmbedComposer
              color={draft.color}
              onColorChange={color => set({ color })}
              value={draft}
              onChange={patch => set(patch)}
              image={{ file: image.file, preview: mediaPreview(image, draft.image), saved: Boolean(draft.image), onPick: image.setFile, onClear: clearImage }}
              thumbnail={{ file: thumbnail.file, preview: mediaPreview(thumbnail, draft.thumbnail), saved: Boolean(draft.thumbnail), onPick: thumbnail.setFile, onClear: clearThumbnail }}
              timestamp={{ checked: draft.timestamp, onChange: timestamp => set({ timestamp }) }}
            />
          </div>
          <div class="event-buttons-grid field-wide">
            {@render eventButton("Кнопка «Участвовать»", draft.joinLabel, draft.joinEmoji, draft.joinStyle, draft.joinEnabled, setButton("join"))}
            {@render eventButton("Кнопка «Отказаться»", draft.leaveLabel, draft.leaveEmoji, draft.leaveStyle, draft.leaveEnabled, setButton("leave"))}
          </div>
          {#if editing}
            <details class="settings-details field-wide">
              <summary>Участники ({editing.counts.joined}{editing.maxParticipants > 0 ? ` / ${editing.maxParticipants}` : ""}{editing.counts.waitlist > 0 ? ` +${editing.counts.waitlist}` : ""})</summary>
              {#if editing.participants.length}
                <div class="event-participants">
                  {#each editing.participants as p (p.userId)}
                    <div class={`event-participant${p.waitlist ? " waitlist" : ""}`}>
                      <div class="event-participant-main">
                        <div class="event-participant-head">
                          <span class="event-participant-name" title={p.userId}>{p.name ?? (p.userId.length > 14 ? `${p.userId.slice(0, 6)}…${p.userId.slice(-4)}` : p.userId)}</span>
                          {#if p.waitlist}<StatusPill tone="pill-err">В очереди</StatusPill>{/if}
                        </div>
                        <time class="muted">{formatTime(p.joinedAt)}</time>
                      </div>
                      <button type="button" class="btn danger small" disabled={panelAction.busy} onclick={() => void removeParticipant(editing, p.userId)}>Удалить</button>
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="muted">Пока никто не записан.</p>
              {/if}
              {#if editing.stats}
                <div class="event-stats">
                  <h3>Итоги события</h3>
                  <div class="event-stats-grid">
                    <span>Записалось<strong>{String(editing.stats.registered ?? "—")}</strong></span>
                    <span>Участников<strong>{String(editing.stats.participants ?? "—")}</strong></span>
                    <span>В очереди<strong>{String(editing.stats.waitlist ?? "—")}</strong></span>
                    <span>Лимит<strong>{String(editing.stats.maxParticipants ?? "—")}</strong></span>
                    <span>Началось<strong>{typeof editing.stats.startedAt === "number" ? formatTime(editing.stats.startedAt) : "—"}</strong></span>
                    <span>Завершено<strong>{typeof editing.stats.completedAt === "number" ? formatTime(editing.stats.completedAt) : "—"}</strong></span>
                  </div>
                </div>
              {/if}
            </details>
          {/if}
          </div>
        </div>
      </section>
    </Workbench>
  </section>
{/if}
