<script lang="ts">
  import { Send, Trash2 } from "@lucide/svelte";
  import { confirmAction } from "./state.svelte.ts";
  import EmbedComposer from "./ui/EmbedComposer.svelte";
  import SaveButton from "./ui/SaveButton.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import WorkbenchItem from "./ui/WorkbenchItem.svelte";
  import TextField from "./ui/TextField.svelte";
  import { clearSessionDraft } from "./state.svelte.ts";
  import { formatTime } from "../../lib/format.ts";
  import { apiGet, apiJson, apiSend, apiUpload } from "./api.ts";
  import { createApiResource, createConfigDraft, createDraftEditor, createPanelAction } from "./state.svelte.ts";
  import { MediaField as MediaFieldState, mediaPreview } from "./state.svelte.ts";
  import { useDashboard, useRegisterChanges } from "./state.svelte.ts";
  import { stableJson } from "../../lib/json.ts";
  import { channelOptions } from "#contracts/dashboard.ts";
  import { emptyEmbedForm, embedFormFromDraft, embedFormFromItem, embedFormPayload, embedPayloadAssets } from "#contracts/embeds.ts";
  import type { EmbedDto, EmbedForm, EmbedPayload, EmbedsGetDto } from "#contracts/embeds.ts";
  import type { EmbedSendingDto } from "#contracts/embeds.ts";
  import { guildEndpoint } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const resources = $derived(dash.resources);
  const channels = $derived(resources?.channels ?? []);
  const resource = createApiResource<EmbedsGetDto>(
    signal => apiGet<EmbedsGetDto>(guildEndpoint(guildId, "embeds"), signal),
    () => [guildId],
    { embeds: [], sendings: [] },
  );
  const data = $derived(resource.data);
  const items = $derived(data.embeds);
  const sendings = $derived(data.sendings);
  const sendingCounts = $derived.by(() => {
    const counts = new Map<number, number>();
    for (const sending of sendings) counts.set(sending.embedId, (counts.get(sending.embedId) ?? 0) + 1);
    return counts;
  });
  const error = $derived(resource.error);
  const loading = $derived(resource.loading);

  let channel = $state("");
  const panelAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });
  const verifyAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });
  let composerEl = $state<HTMLElement>();
  const image = new MediaFieldState();
  const thumbnail = new MediaFieldState();
  const authorIcon = new MediaFieldState();
  const draftKey = `goplay-draft-embeds-${dash.guildId}`;
  const draft = createConfigDraft<EmbedForm>(emptyEmbedForm, true);
  const form = $derived(draft.value);
  const dirty = $derived(draft.dirty || Boolean(image.file || thumbnail.file || authorIcon.file));
  const editor = createDraftEditor<EmbedForm, EmbedDto>({
    draft,
    key: draftKey,
    enabled: () => Boolean(guildId),
    dirty: () => dirty,
    deps: () => [form],
    value: () => form,
    empty: emptyEmbedForm,
    fromItem: embedFormFromItem,
    items: () => items,
    idOf: current => current.id,
    restore: saved => {
      const restored = embedFormFromDraft(saved);
      return restored ? { value: restored.form, ...(restored.pendingId !== undefined ? { pendingId: restored.pendingId } : {}) } : null;
    },
    clearFiles: () => { image.clear(); thumbnail.clear(); authorIcon.clear(); },
    onEdit: () => composerEl?.scrollIntoView({ behavior: "smooth", block: "start" }),
    ready: () => !loading && !error,
  });
  const setForm = (patch: Partial<EmbedForm>) => draft.setValue(current => ({ ...current, ...patch }));

  $effect(() => () => { image.dispose(); thumbnail.dispose(); authorIcon.dispose(); });

  const payload: EmbedPayload = $derived(embedFormPayload(form));

  function verifySendings() {
    void verifyAction.run(
      () => apiSend<EmbedsGetDto>(guildEndpoint(guildId, "embeds"), { method: "PATCH" }, "Не удалось проверить отправления."),
      next => {
        resource.setData(next);
        const current = next.embeds.find(item => item.id === draft.value.id);
        if (current) draft.patch(value => value.id === current.id ? { ...value, published: Boolean(current.messageId) } : value);
        return { message: "Список отправлений проверен." };
      },
    );
  }

  const editTemplate = (item: EmbedDto) => editor.edit(item);
  const reset = (force = false) => editor.reset(force);
  const restoreSaved = () => editor.restoreSaved();

  const clearImage = () => { setForm({ image: "" }); image.clear(); };
  const clearThumbnail = () => { setForm({ thumbnail: "" }); thumbnail.clear(); };
  const clearAuthor = () => { setForm({ authorIcon: "" }); authorIcon.clear(); };

  async function submit(action: "save" | "update", report = true): Promise<boolean> {
    if (panelAction.busy) return false;
    if (!form.name.trim()) { dash.fail("Укажите название шаблона."); return false; }
    const requestForm = form;
    const requestFiles = { image: image.file, thumbnail: thumbnail.file, author: authorIcon.file };
    const upload = new FormData();
    upload.set("data", JSON.stringify({ id: form.id, name: form.name, mode: form.mode, saveOnly: action === "save", updateMessage: action === "update", payload }));
    if (image.file) upload.set("imageFile", image.file);
    if (thumbnail.file) upload.set("thumbnailFile", thumbnail.file);
    if (authorIcon.file) upload.set("authorFile", authorIcon.file);
    const ok = await panelAction.run(
      () => apiUpload<{ id?: number; payload?: EmbedPayload }>(guildEndpoint(guildId, "embeds"), upload, "Не удалось сохранить сообщение."),
      data => {
        const message = report ? { message: action === "save" ? "Шаблон сохранён. Его можно отправить из списка выше." : "Опубликованное сообщение обновлено." } : undefined;
        if (draft.value.id !== requestForm.id) return message;
        const contentChanged = stableJson(form) !== stableJson(requestForm);
        const filesChanged = image.file !== requestFiles.image || thumbnail.file !== requestFiles.thumbnail || authorIcon.file !== requestFiles.author;
        const savedId = action === "save" && data.id ? data.id : requestForm.id;
        const assets = embedPayloadAssets(data.payload);
        const next: EmbedForm = { ...requestForm, ...(savedId ? { id: savedId } : {}), ...(action === "update" ? { published: true } : {}), ...assets };
        if (!contentChanged && !filesChanged) {
          draft.commit(next);
        } else {
          draft.markSaved(next);
          draft.setValue(current => {
            const patch: Partial<EmbedForm> = savedId && current.id === undefined ? { id: savedId } : {};
            if (action === "update") patch.published = true;
            if (current.image === requestForm.image && image.file === requestFiles.image) patch.image = assets.image;
            if (current.thumbnail === requestForm.thumbnail && thumbnail.file === requestFiles.thumbnail) patch.thumbnail = assets.thumbnail;
            if (current.authorIcon === requestForm.authorIcon && authorIcon.file === requestFiles.author) patch.authorIcon = assets.authorIcon;
            return Object.keys(patch).length ? { ...current, ...patch } : current;
          });
        }
        if (image.file === requestFiles.image) image.clear();
        if (thumbnail.file === requestFiles.thumbnail) thumbnail.clear();
        if (authorIcon.file === requestFiles.author) authorIcon.clear();
        if (!contentChanged && !filesChanged) clearSessionDraft(draftKey);
        return message;
      },
      resource.reload,
    );
    return ok === true;
  }

  useRegisterChanges("embeds", () => ({ dirty, save: report => submit("save", report), discard: restoreSaved }));

  async function resend(item: EmbedDto) {
    if (!channel) { dash.fail("Выберите канал для отправки шаблона."); return; }
    await panelAction.run(
      () => apiJson<{ messageId?: string }>(guildEndpoint(guildId, "embeds"), "POST", { id: item.id, name: item.name, channelId: channel, mode: item.mode, payload: item.payload }, "Не удалось отправить шаблон."),
      () => {
        draft.patch(value => value.id === item.id ? { ...value, published: true } : value);
        return { message: "Шаблон отправлен." };
      },
      resource.reload,
    );
  }

  async function remove(item: EmbedDto) {
    if (!(await confirmAction(`Удалить «${item.name}» из Discord и списка шаблонов?`, "Удалить", "danger"))) return;
    await panelAction.run(
      () => apiSend<{ warning?: string }>(guildEndpoint(guildId, `embeds?id=${item.id}`), { method: "DELETE" }, "Не удалось удалить сообщение."),
      data => {
        if (draft.value.id === item.id) void reset(true);
        return { message: data.warning ?? "Embed-сообщение удалено.", ...(data.warning ? { tone: "warn" as const } : {}) };
      },
      resource.reload,
    );
  }

  async function removeSending(s: EmbedSendingDto) {
    if (!(await confirmAction("Удалить это отправленное сообщение из Discord?", "Удалить", "danger"))) return;
    await panelAction.run(
      () => apiSend<{ detached?: boolean }>(guildEndpoint(guildId, `embeds?sendingId=${s.id}`), { method: "DELETE" }, "Не удалось удалить сообщение."),
      data => {
        if (data.detached) draft.patch(value => value.id === s.embedId ? { ...value, published: false } : value);
        return { message: "Отправленное сообщение удалено." };
      },
      resource.reload,
    );
  }

  const selectedItem = $derived(items.find(item => item.id === form.id) ?? null);
  const selectedSendings = $derived(form.id ? sendings.filter(sending => sending.embedId === form.id) : []);
</script>

<SettingsGate error={error} loaded={!loading || items.length > 0} onRetry={resource.reload} loading="Загрузка сообщений">
  <section class="panel-stack">
    <Workbench listLabel={`Шаблоны · ${items.length}`}>
      {#snippet listAction()}
        <button type="button" class="btn secondary small" disabled={panelAction.busy} onclick={() => void reset()}>Новый</button>
      {/snippet}
      {#snippet list()}
        {#if items.length}
          {#each items as item (item.id)}
            <WorkbenchItem active={form.id === item.id} onClick={() => void editTemplate(item)}>
              {#snippet title()}{item.name}{/snippet}
              {#snippet meta()}{item.messageId ? "Опубликовано" : "Черновик"}{sendingCounts.get(item.id) ? ` · отправлений: ${sendingCounts.get(item.id)}` : ""}{/snippet}
              {#snippet actions()}
                <button type="button" class="btn success small icon-only" disabled={panelAction.busy} onclick={() => void resend(item)} aria-label={`Отправить ${item.name}`}><Send size={13} /></button>
                <button type="button" class="btn danger small icon-only" disabled={panelAction.busy} onclick={() => void remove(item)} aria-label={`Удалить ${item.name}`}><Trash2 size={13} /></button>
              {/snippet}
            </WorkbenchItem>
          {/each}
        {:else}
          <p class="muted">Сохранённых сообщений пока нет.</p>
        {/if}
      {/snippet}
      <section class="card workbench-editor" bind:this={composerEl}>
        <div class="workbench-editor-head">
          <h2>{form.id ? "Редактирование сообщения" : "Новое сообщение"}</h2>
          <div class="row-actions">
            {#if selectedItem}<button type="button" class="btn success small" disabled={panelAction.busy} onclick={() => void resend(selectedItem)}>Отправить</button>{/if}
            <button type="button" class="btn secondary small" disabled={verifyAction.busy} onclick={() => void verifySendings()}>{verifyAction.busy ? "Проверяем…" : "Проверить"}</button>
            <SaveButton saving={panelAction.busy} disabled={!dirty} onClick={() => void submit("save")} label="Сохранить шаблон" />
            {#if form.published}
              <SaveButton saving={panelAction.busy} disabled={!dirty} onClick={() => void submit("update")} label="Обновить" savingLabel="Обновляем…" />
            {/if}
            {#if form.id}<button type="button" class="btn secondary small" disabled={panelAction.busy} onclick={() => void reset()}>Новый</button>{/if}
          </div>
        </div>
        <div class="workbench-editor-body is-simple">
          <div class="rule-config">
          <div class="settings-field-grid field-wide">
            <TextField label="Название" value={form.name} maxlength={100} onChange={name => setForm({ name })} />
            <label>Тип
              <Select value={form.mode} onChange={mode => setForm({ mode: mode as "embed" | "text" })} ariaLabel="Тип сообщения" options={[{ value: "embed", label: "Embed" }, { value: "text", label: "Текст" }]} />
            </label>
            <label>Канал для отправки
              <Select value={channel} onChange={value => { channel = value; }} ariaLabel="Канал для отправки" options={channelOptions(channels, "Выберите канал")} />
            </label>
          </div>
          {#if form.mode === "embed"}
            <div class="field-wide">
              <EmbedComposer
                color={form.color}
                onColorChange={color => setForm({ color })}
                value={form}
                onChange={patch => setForm(patch)}
                image={{ file: image.file, preview: mediaPreview(image, form.image), saved: Boolean(form.image), onPick: image.setFile, onClear: clearImage }}
                thumbnail={{ file: thumbnail.file, preview: mediaPreview(thumbnail, form.thumbnail), saved: Boolean(form.thumbnail), onPick: thumbnail.setFile, onClear: clearThumbnail }}
                author={{
                  name: form.author,
                  url: form.authorUrl,
                  icon: { file: authorIcon.file, preview: mediaPreview(authorIcon, form.authorIcon), saved: Boolean(form.authorIcon), onPick: authorIcon.setFile, onClear: clearAuthor },
                  onChange: patch => setForm({
                    ...(patch.name !== undefined ? { author: patch.name } : {}),
                    ...(patch.url !== undefined ? { authorUrl: patch.url } : {}),
                  }),
                }}
              />
            </div>
          {:else}
            <label class="field-wide">Текст<textarea rows={7} value={form.description} maxlength={2000} oninput={e => setForm({ description: e.currentTarget.value })}></textarea></label>
          {/if}
          {#if form.id && !form.published}<p class="hint field-wide">Шаблон сохранён. Отправьте его кнопкой «Отправить».</p>{/if}
          {#if selectedSendings.length > 0}
            <details class="settings-details field-wide">
              <summary>Отправления ({selectedSendings.length})</summary>
              <div class="sending-list">
                {#each selectedSendings as sending (sending.id)}
                  {const ch = $derived(channels.find(c => c.id === sending.channelId))}
                  <span class="sending-item">#{ch?.name ?? sending.channelId} — {formatTime(sending.sentAt)}
                    {" "}
                    <button type="button" class="btn danger small icon-only" aria-label={`Удалить отправленную копию от ${formatTime(sending.sentAt)}`} disabled={panelAction.busy} onclick={() => void removeSending(sending)}><Trash2 size={12} /></button>
                  </span>
                {/each}
              </div>
            </details>
          {/if}
          </div>
        </div>
      </section>
    </Workbench>
  </section>
</SettingsGate>
