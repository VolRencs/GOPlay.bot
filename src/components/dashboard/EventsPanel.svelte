<script lang="ts">
  import { Trash2 } from "@lucide/svelte";
  import { eventStatusMeta } from "#lib/labels.ts";
  import { userRef } from "#lib/format.ts";
  import { MAX_PARTICIPANTS_LIMIT, MAX_RECURRENCE_INTERVAL_DAYS, type EventStatus, type RecurrenceFrequency } from "#contracts/events.ts";
  import { emptyEventForm, eventDraftFromItem, eventFormFromDraft, eventPayloadFromDraft, nonEmptyFields, parseReminderInput, type EventDraft, type EventFormState, type EventListDto, type EventListItemDto } from "#contracts/events.ts";
  import { buttonColorOptionsList, channelOptions } from "#contracts/dashboard.ts";
  import { confirmAction } from "./state.svelte.ts";
  import EmbedComposer from "./ui/EmbedComposer.svelte";
  import EmojiPicker from "./ui/EmojiPicker.svelte";
  import NumberField from "./ui/NumberField.svelte";
  import SaveButton from "./ui/SaveButton.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import Select from "./ui/Select.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import ToggleList from "./ui/ToggleList.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import TextField from "./ui/TextField.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import WorkbenchItem from "./ui/WorkbenchItem.svelte";
  import { formatTime } from "../../lib/format.ts";
  import { apiGet, apiSend, apiUpload } from "./api.ts";
  import { clearSessionDraft, createConfigDraft, createDraftEditor, createPagedResource, createPanelAction } from "./state.svelte.ts";
  import { MediaField, mediaPreview } from "./state.svelte.ts";
  import { useDashboard, useRegisterChanges } from "./state.svelte.ts";
  import { stableJson } from "../../lib/json.ts";
  import { guildEndpoint } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const resources = $derived(dash.resources);
  const channels = $derived(resources?.channels ?? []);
  const roles = $derived(resources?.roles ?? []);
  const emojis = $derived(resources?.emojis ?? []);
  const pageSize = 50;
  const eventsUrl = (pageOffset: number) => `${guildEndpoint(guildId, "events")}?limit=${pageSize}&offset=${pageOffset}`;
  const resource = createPagedResource<EventListItemDto>({
    deps: () => [guildId],
    load: async (offset, signal) => {
      const result = await apiGet<EventListDto>(eventsUrl(offset), signal);
      if (!result.ok) return result;
      return { ok: true, data: { items: result.data.events, total: result.data.total, hasMore: offset + result.data.events.length < result.data.total } };
    },
    onMoreError: dash.fail,
  });
  const error = $derived(resource.error);
  const loading = $derived(resource.loading);
  const events = $derived(resource.items ?? []);
  const total = $derived(resource.total);

  const config = createConfigDraft<EventFormState>(emptyEventForm, true);
  const formState = $derived(config.value);
  const editingId = $derived(formState.editingId);
  const draft = $derived(formState.draft);
  const formDirty = $derived(config.dirty);
  const panelAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });

  const image = new MediaField();
  const thumbnail = new MediaField();
  const dirty = $derived(formDirty || Boolean(image.file || thumbnail.file));
  $effect(() => () => { image.dispose(); thumbnail.dispose(); });

  const draftKey = `goplay-draft-event-${dash.guildId}`;
  const editing = $derived(events.find(e => e.id === editingId) ?? null);
  const editor = createDraftEditor<EventFormState, EventListItemDto>({
    draft: config,
    key: draftKey,
    enabled: () => Boolean(guildId),
    dirty: () => dirty,
    deps: () => [formState],
    value: () => ({ editingId, ...draft }),
    empty: emptyEventForm,
    fromItem: item => ({ editingId: item.id, draft: eventDraftFromItem(item) }),
    items: () => events,
    idOf: state => state.editingId,
    restore: (saved, current) => {
      const restored = eventFormFromDraft(saved, current);
      return restored ? { value: restored, ...(restored.editingId ? { pendingId: restored.editingId } : {}) } : null;
    },
    clearFiles: () => { image.clear(); thumbnail.clear(); },
    ready: () => !loading && !error,
    hasMore: () => resource.hasMore,
    loadMore: resource.loadMore,
  });
  const edit = (item: EventListItemDto) => editor.edit(item);
  const reset = (force = false) => editor.reset(force);
  const restoreSaved = () => editor.restoreSaved();

  async function save(statusOverride?: EventStatus, report = true): Promise<boolean> {
    if (panelAction.busy) return false;
    const scheduledMs = new Date(draft.scheduledAt).getTime();
    if (!Number.isFinite(scheduledMs)) { dash.fail("Укажите дату и время события."); return false; }
    if (!draft.channelId) { dash.fail("Выберите канал события."); return false; }
    const request = config.value;
    const requestDraft = request.draft;
    const requestEditingId = request.editingId;
    const requestFiles = { image: image.file, thumbnail: thumbnail.file };
    const payload = eventPayloadFromDraft(draft, { ...(editingId ? { id: editingId } : {}), ...(statusOverride ? { statusOverride } : {}), scheduledAt: scheduledMs });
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
      resource.reload,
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
      resource.reload,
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
      resource.reload,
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
    <TextField label="Подпись" value={label} maxlength={80} onChange={label => onChange({ label })} />
    <EmojiPicker value={emoji} onChange={emoji => onChange({ emoji })} serverEmojis={emojis} />
    <label>
      Цвет
      <Select value={style} onChange={style => onChange({ style })} ariaLabel="Цвет кнопки" options={buttonColorOptionsList} />
    </label>
    <ToggleRow label="Кнопка видна" checked={enabled} onChange={enabled => onChange({ enabled })} />
  </div>
{/snippet}

{#if error && !events.length}
  <SettingsGate {error} loaded={false} onRetry={resource.reload} />
{:else if loading && !events.length}
  <SettingsGate error={null} loaded={false} onRetry={resource.reload} loading="Загрузка событий" />
{:else}
  <section class="panel-stack">
    {#if error}<div class="card settings-card" role="alert"><p class="error-note">⚠ {error}</p><button type="button" class="btn secondary small" onclick={resource.reload}>Повторить</button></div>{/if}
    <Workbench listLabel={total > events.length ? `События · ${events.length} из ${total}` : `События · ${events.length}`}>
      {#snippet listAction()}
        <button type="button" class="btn secondary small" disabled={panelAction.busy} onclick={() => void reset()}>Новое</button>
      {/snippet}
      {#snippet list()}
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
          <button type="button" class="btn secondary small" disabled={resource.busyMore} onclick={() => resource.loadMore()}>
            {resource.busyMore ? "Загружаем…" : `Показать ещё (${total - events.length})`}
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
            <TextField label="Дата и время" type="datetime-local" value={draft.scheduledAt} onChange={scheduledAt => set({ scheduledAt })} />
            <NumberField label="Лимит участников" hint="(0 — без лимита)" min={0} max={MAX_PARTICIPANTS_LIMIT} value={draft.maxParticipants} onChange={maxParticipants => set({ maxParticipants })} />
            <label>Роль события (необязательно)<Select value={draft.eventRoleId} onChange={eventRoleId => set({ eventRoleId })} ariaLabel="Роль события" options={[{ value: "", label: "Без роли" }, ...roles.map(r => ({ value: r.id, label: r.name }))]} /></label>
            <TextField label="Напоминания, минуты через запятую" value={draft.reminders} placeholder="60, 1440, 10080" onChange={reminders => set({ reminders })} />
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
