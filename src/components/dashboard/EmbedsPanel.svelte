<script lang="ts">
  import { Send, Trash2 } from "@lucide/svelte";
  import { channelOptions } from "./types.ts";
  import { confirmAction, confirmDiscard } from "./ui/confirm.svelte.ts";
  import EmbedComposer from "./ui/EmbedComposer.svelte";
  import SaveButton from "./ui/SaveButton.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import WorkbenchItem from "./ui/WorkbenchItem.svelte";
  import WorkbenchSideHead from "./ui/WorkbenchSideHead.svelte";
  import { asFields, asString, clearSessionDraft, createSessionDraft, createSessionDraftRestore } from "./drafts.svelte.ts";
  import { formatTime } from "../../lib/format.ts";
  import { apiGet, apiJson, apiSend, apiUpload } from "./api.ts";
  import { createApiResource, createConfigDraft, createPanelAction } from "./hooks.svelte.ts";
  import { MediaField as MediaFieldState, mediaPreview } from "./actions.svelte.ts";
  import { useDashboard, useRegisterChanges } from "./DashboardContext.svelte.ts";
  import { stableJson } from "../../lib/json.ts";
  import { colorNumberToHex, hexToColorNumber, DEFAULT_ACCENT, type EmbedField, type EmbedPayload } from "./types.ts";
  import type { EmbedDto, EmbedSendingDto, EmbedsGetDto } from "#contracts/embeds.ts";
  import { guildEndpoint } from "#contracts/dashboard.ts";

  const INHERIT_CHANNEL = "Использовать исходный канал";

  type EmbedForm = {
    id?: number;
    published: boolean;
    name: string;
    mode: "embed" | "text";
    title: string;
    description: string;
    footer: string;
    author: string;
    authorUrl: string;
    authorIcon: string;
    color: string;
    fields: EmbedField[];
    image: string;
    thumbnail: string;
  };
  const emptyEmbedForm = (): EmbedForm => ({ published: false, name: "", mode: "embed", title: "", description: "", footer: "", author: "", authorUrl: "", authorIcon: "", color: DEFAULT_ACCENT, fields: [], image: "", thumbnail: "" });
  function embedFormFromItem(item: EmbedDto): EmbedForm {
    const p = item.payload;
    return {
      id: item.id,
      published: Boolean(item.messageId),
      name: item.name,
      mode: item.mode,
      title: p.title ?? "",
      description: p.description ?? "",
      footer: p.footer?.text ?? "",
      author: p.author?.name ?? "",
      authorUrl: p.author?.url ?? "",
      authorIcon: p.author?.iconUrl ?? "",
      color: colorNumberToHex(p.color),
      fields: (p.fields ?? []).map(field => ({ ...field, inline: Boolean(field.inline) })),
      image: p.image?.url ?? "",
      thumbnail: p.thumbnail?.url ?? "",
    };
  }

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
  let pendingBaselineId = $state<number | null>(null);
  const draft = createConfigDraft<EmbedForm>(emptyEmbedForm, true);
  const form = $derived(draft.value);
  const formDirty = $derived(draft.dirty);
  const setForm = (patch: Partial<EmbedForm>) => draft.setValue(current => ({ ...current, ...patch }));
  const panelAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });
  const verifyAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });
  let composerEl = $state<HTMLElement>();
  const image = new MediaFieldState();
  const thumbnail = new MediaFieldState();
  const authorIcon = new MediaFieldState();
  const dirty = $derived(formDirty || Boolean(image.file || thumbnail.file || authorIcon.file));

  $effect(() => () => { image.dispose(); thumbnail.dispose(); authorIcon.dispose(); });

  const draftKey = `goplay-draft-embeds-${dash.guildId}`;
  createSessionDraft(draftKey, () => Boolean(guildId) && dirty, () => [form], () => form);
  createSessionDraftRestore(draftKey, d => {
    const savedId = typeof d.id === "number" && Number.isInteger(d.id) && d.id > 0 ? d.id : undefined;
    if (savedId === undefined && !Object.keys(d).length) return;
    const savedColor = asString(d.color, DEFAULT_ACCENT);
    if (savedId !== undefined) pendingBaselineId = savedId;
    setForm({
      ...(savedId !== undefined ? { id: savedId, published: d.published === true } : {}),
      name: asString(d.name), mode: d.mode === "text" ? "text" : "embed", title: asString(d.title), description: asString(d.description),
      footer: asString(d.footer), author: asString(d.author), authorUrl: asString(d.authorUrl), authorIcon: asString(d.authorIcon),
      color: /^#[0-9a-f]{6}$/i.test(savedColor) ? savedColor : DEFAULT_ACCENT, fields: asFields(d.fields), image: asString(d.image), thumbnail: asString(d.thumbnail),
    });
  });

  $effect(() => {
    const id = pendingBaselineId;
    if (id === null) return;
    if (form.id !== id) { pendingBaselineId = null; return; }
    const item = items.find(entry => entry.id === id);
    if (!item) return;
    draft.markSaved(embedFormFromItem(item));
    pendingBaselineId = null;
  });

  const payload: EmbedPayload = $derived({
    title: form.title,
    description: form.description,
    color: hexToColorNumber(form.color),
    footer: { text: form.footer },
    ...(form.author.trim() ? { author: { name: form.author, ...(form.authorUrl.trim() ? { url: form.authorUrl.trim() } : {}), ...(form.authorIcon ? { iconUrl: form.authorIcon } : {}) } } : {}),
    fields: form.fields,
    image: { url: form.image },
    thumbnail: { url: form.thumbnail },
  });

  const payloadAssets = (savedPayload: EmbedPayload | undefined) => ({
    image: savedPayload?.image?.url ?? "",
    thumbnail: savedPayload?.thumbnail?.url ?? "",
    authorIcon: savedPayload?.author?.iconUrl ?? "",
  });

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

  async function editTemplate(item: EmbedDto) {
    if (!(await confirmDiscard(dirty))) return;
    pendingBaselineId = null;
    clearSessionDraft(draftKey);
    draft.commit(embedFormFromItem(item));
    image.clear(); thumbnail.clear(); authorIcon.clear();
    composerEl?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function reset(force = false) {
    if (!force && !(await confirmDiscard(dirty))) return;
    pendingBaselineId = null;
    draft.commit(emptyEmbedForm());
    image.clear(); thumbnail.clear(); authorIcon.clear();
    clearSessionDraft(draftKey);
  }

  function restoreSaved() {
    pendingBaselineId = null;
    draft.reset();
    image.clear(); thumbnail.clear(); authorIcon.clear();
    clearSessionDraft(draftKey);
  }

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
        const assets = payloadAssets(data.payload);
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
    const targetChannel = channel || item.channelId;
    if (!targetChannel) { dash.fail("Выберите канал для первого отправления шаблона."); return; }
    await panelAction.run(
      () => apiJson<{ messageId?: string }>(guildEndpoint(guildId, "embeds"), "POST", { id: item.id, name: item.name, channelId: targetChannel, mode: item.mode, payload: item.payload }, "Не удалось отправить шаблон."),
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
    <Workbench>
      {#snippet list()}
        <WorkbenchSideHead label={`Шаблоны · ${items.length}`}>
          {#snippet action()}
            <button type="button" class="btn secondary small" disabled={panelAction.busy} onclick={() => void reset()}>Новый</button>
          {/snippet}
        </WorkbenchSideHead>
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
            <label>Название<input value={form.name} maxlength={100} oninput={e => setForm({ name: e.currentTarget.value })} /></label>
            <label>Тип
              <Select value={form.mode} onChange={mode => setForm({ mode: mode as "embed" | "text" })} ariaLabel="Тип сообщения" options={[{ value: "embed", label: "Embed" }, { value: "text", label: "Текст" }]} />
            </label>
            <label>Канал для отправки
              <Select value={channel} onChange={value => { channel = value; }} ariaLabel="Канал для отправки" placeholder={INHERIT_CHANNEL} options={channelOptions(channels, INHERIT_CHANNEL)} />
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
