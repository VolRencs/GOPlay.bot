"use client";

import { useRef, useState } from "react";
import { Send, Trash2 } from "lucide-react";
import { CardHeader, channelOptions, clearSessionDraft, confirmAction, confirmDiscard, EmbedComposer, SaveButton, SectionError, Select, asFields, asString, useSessionDraft, useSessionDraftRestore } from "./ui.tsx";
import { formatTime } from "../../lib/format.ts";
import { apiGet, apiJson, apiSend } from "./api.ts";
import { useApiResource, useMediaField, usePanelAction } from "./hooks.ts";
import { useDashboard, useRegisterChanges } from "./DashboardContext.tsx";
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

export function EmbedsPanel() {
  const { guildId, resources, notify: onDone, fail: onError } = useDashboard();
  const channels = resources?.channels ?? [];
  const { data, setData, reload, error, loading } = useApiResource<EmbedsGetDto>(
    signal => apiGet<EmbedsGetDto>(guildEndpoint(guildId, "embeds"), signal),
    [guildId],
    { embeds: [], sendings: [] },
  );
  const { embeds: items, sendings } = data;
  const [channel, setChannel] = useState("");
  const [form, setFormState] = useState<EmbedForm>(emptyEmbedForm);
  const formRef = useRef(form);
  formRef.current = form;
  const [savedForm, setSavedForm] = useState(() => stableJson(emptyEmbedForm()));
  const dirty = stableJson(form) !== savedForm;
  const setForm = (patch: Partial<EmbedForm>) => setFormState(current => ({ ...current, ...patch }));
  const { busy, run } = usePanelAction({ onDone, onError });
  const { busy: verifying, run: runVerify } = usePanelAction({ onDone, onError });
  const composerRef = useRef<HTMLDivElement>(null);
  const image = useMediaField(form.image);
  const thumbnail = useMediaField(form.thumbnail);
  const authorIcon = useMediaField(form.authorIcon);

  const draftKey = `goplay-draft-embeds-${guildId}`;
  useSessionDraft(draftKey, Boolean(guildId) && dirty, [form], () => form);
  useSessionDraftRestore(draftKey, d => {
    const hasContent = asString(d.title) || asString(d.description) || asString(d.name);
    if (d.id || !hasContent) return;
    setForm({
      name: asString(d.name), mode: d.mode === "text" ? "text" : "embed", title: asString(d.title), description: asString(d.description),
      footer: asString(d.footer), author: asString(d.author), authorUrl: asString(d.authorUrl), authorIcon: asString(d.authorIcon),
      color: asString(d.color, DEFAULT_ACCENT), fields: asFields(d.fields), image: asString(d.image), thumbnail: asString(d.thumbnail),
    });
  });

  const payload: EmbedPayload = {
    title: form.title,
    description: form.description,
    color: hexToColorNumber(form.color),
    footer: { text: form.footer },
    ...(form.author.trim() ? { author: { name: form.author, ...(form.authorUrl.trim() ? { url: form.authorUrl.trim() } : {}), ...(form.authorIcon ? { iconUrl: form.authorIcon } : {}) } } : {}),
    fields: form.fields,
    image: { url: form.image },
    thumbnail: { url: form.thumbnail },
  };

  function verifySendings() {
    void runVerify(
      () => apiSend<EmbedsGetDto>(guildEndpoint(guildId, "embeds"), { method: "PATCH" }, "Не удалось проверить отправления."),
      next => { setData(next); return { message: "Список отправлений проверен." }; },
    );
  }

  async function editTemplate(item: EmbedDto) {
    if (!(await confirmDiscard(dirty))) return;
    clearSessionDraft(draftKey);
    const p = item.payload;
    const next: EmbedForm = {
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
    setFormState(next);
    setSavedForm(stableJson(next));
    image.clear(); thumbnail.clear(); authorIcon.clear();
    composerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function reset(force = false) {
    if (!force && !(await confirmDiscard(dirty))) return;
    const blank = emptyEmbedForm();
    setFormState(blank);
    setSavedForm(stableJson(blank));
    image.clear(); thumbnail.clear(); authorIcon.clear();
    clearSessionDraft(draftKey);
  }

  function restoreSaved() {
    try { setFormState(JSON.parse(savedForm) as EmbedForm); }
    catch { setFormState(emptyEmbedForm()); }
    image.clear(); thumbnail.clear(); authorIcon.clear();
    try { sessionStorage.removeItem(draftKey); } catch {}
  }

  const clearImage = () => { setForm({ image: "" }); image.clear(); };
  const clearThumbnail = () => { setForm({ thumbnail: "" }); thumbnail.clear(); };
  const clearAuthor = () => { setForm({ authorIcon: "" }); authorIcon.clear(); };

  async function submit(action: "save" | "update", report = true): Promise<boolean> {
    if (busy) return false;
    if (!form.name.trim()) { onError("Укажите название шаблона."); return false; }
    const requestForm = form;
    const requestFiles = { image: image.file, thumbnail: thumbnail.file, author: authorIcon.file };
    const upload = new FormData();
    upload.set("data", JSON.stringify({ id: form.id, name: form.name, mode: form.mode, saveOnly: action === "save", updateMessage: action === "update", payload }));
    if (image.file) upload.set("imageFile", image.file);
    if (thumbnail.file) upload.set("thumbnailFile", thumbnail.file);
    if (authorIcon.file) upload.set("authorFile", authorIcon.file);
    const ok = await run(
      () => apiSend<{ id?: number }>(guildEndpoint(guildId, "embeds"), { method: "POST", body: upload }, "Не удалось сохранить сообщение."),
      data => {
        if (stableJson(formRef.current) !== stableJson(requestForm)
          || image.file !== requestFiles.image || thumbnail.file !== requestFiles.thumbnail || authorIcon.file !== requestFiles.author) return undefined;
        const savedId = action === "save" && data.id ? data.id : requestForm.id;
        setFormState(current => savedId ? { ...current, id: savedId } : current);
        setSavedForm(stableJson({ ...requestForm, ...(savedId ? { id: savedId } : {}) }));
        clearSessionDraft(draftKey);
        return report ? { message: action === "save" ? "Шаблон сохранён. Его можно отправить из списка выше." : "Опубликованное сообщение обновлено." } : undefined;
      },
      reload,
    );
    return ok === true;
  }

  useRegisterChanges("embeds", { dirty, save: report => submit("save", report), discard: restoreSaved });

  async function resend(item: EmbedDto) {
    const targetChannel = channel || item.channelId;
    if (!targetChannel) return onError("Выберите канал для первого отправления шаблона.");
    await run(
      () => apiJson<unknown>(guildEndpoint(guildId, "embeds"), "POST", { id: item.id, name: item.name, channelId: targetChannel, mode: item.mode, payload: item.payload }, "Не удалось отправить шаблон."),
      () => ({ message: "Шаблон отправлен." }),
      reload,
    );
  }

  async function remove(item: EmbedDto) {
    if (!(await confirmAction(`Удалить «${item.name}» из Discord и списка шаблонов?`, "Удалить"))) return;
    await run(
      () => apiSend<unknown>(guildEndpoint(guildId, `embeds?id=${item.id}`), { method: "DELETE" }, "Не удалось удалить сообщение."),
      () => {
        void reset(true);
        return { message: "Embed-сообщение удалено." };
      },
      reload,
    );
  }

  async function removeSending(s: EmbedSendingDto) {
    if (!(await confirmAction("Удалить это отправленное сообщение из Discord?", "Удалить"))) return;
    await run(
      () => apiSend<unknown>(guildEndpoint(guildId, `embeds?sendingId=${s.id}`), { method: "DELETE" }, "Не удалось удалить сообщение."),
      () => ({ message: "Отправленное сообщение удалено." }),
      reload,
    );
  }

  if (error) return <SectionError message={error} onRetry={reload}/>;
  if (loading && !items.length) return <p className="muted">Загрузка сообщений…</p>;

  const selectedItem = items.find(item => item.id === form.id) ?? null;
  const selectedSendings = form.id ? sendings.filter(sending => sending.embedId === form.id) : [];

  return (
    <section className="panel-stack">
      <article className="card settings-card">
        <CardHeader title="Embeds" note={`${items.length} шаблонов`}
          action={<div className="row-actions">
            <button type="button" className="btn secondary" disabled={verifying} onClick={() => void verifySendings()}>{verifying ? "Проверяем…" : "Проверить"}</button>
            <SaveButton saving={busy} disabled={!dirty} onClick={() => void submit("save")} label="Сохранить шаблон"/>
            {form.published && <SaveButton saving={busy} disabled={!dirty} onClick={() => void submit("update")} label="Обновить" savingLabel="Обновляем…"/>}
          </div>}/>
        <label>
          Канал для отправки
          <Select value={channel} onChange={setChannel} ariaLabel="Канал для отправки"
            placeholder={INHERIT_CHANNEL} options={channelOptions(channels, INHERIT_CHANNEL)}/>
        </label>
      </article>

      <div className="workbench">
        <aside className="card workbench-list">
          <div className="workbench-side-head">
            <span className="field-label">Шаблоны</span>
            <button type="button" className="btn secondary small" onClick={() => void reset()}>Новый</button>
          </div>
          {items.length ? items.map(item => {
            const count = sendings.filter(sending => sending.embedId === item.id).length;
            return (
              <div className={`workbench-item${form.id === item.id ? " active" : ""}`} key={item.id}>
                <button type="button" className="workbench-item-main" onClick={() => void editTemplate(item)}>
                  <strong>{item.name}</strong>
                  <small>{item.messageId ? "Опубликовано" : "Черновик"}{count ? ` · отправлений: ${count}` : ""}</small>
                </button>
                <button type="button" className="btn success small icon-only" disabled={busy} onClick={() => void resend(item)} aria-label={`Отправить ${item.name}`}><Send size={13}/></button>
                <button type="button" className="btn danger small icon-only" disabled={busy} onClick={() => void remove(item)} aria-label={`Удалить ${item.name}`}><Trash2 size={13}/></button>
              </div>
            );
          }) : <p className="muted">Сохранённых сообщений пока нет.</p>}
        </aside>

        <section className="card workbench-editor" ref={composerRef}>
          <div className="workbench-editor-head">
            <h2>{form.id ? "Редактирование сообщения" : "Новое сообщение"}</h2>
            <div className="row-actions">
              {selectedItem && <button type="button" className="btn success small" disabled={busy} onClick={() => void resend(selectedItem)}>Отправить</button>}
              {form.id && <button type="button" className="btn secondary small" disabled={busy} onClick={() => void reset()}>Новый</button>}
            </div>
          </div>
          <div className="workbench-editor-body is-simple">
            <div className="rule-config">
              <div className="compact-form-grid field-wide">
                <label>Название<input value={form.name} maxLength={100} onChange={e => setForm({ name: e.target.value })}/></label>
                <label>Тип
                  <Select value={form.mode} onChange={mode => setForm({ mode: mode as "embed" | "text" })} ariaLabel="Тип сообщения"
                    options={[{ value: "embed", label: "Embed" }, { value: "text", label: "Текст" }]}/>
                </label>
              </div>
              {form.mode === "embed" ? (
                <div className="field-wide"><EmbedComposer
                  color={form.color}
                  onColorChange={color => setForm({ color })}
                  value={form}
                  onChange={patch => setForm(patch)}
                  image={{ file: image.file, preview: image.preview, saved: Boolean(form.image), inputRef: image.inputRef, onPick: image.setFile, onClear: clearImage }}
                  thumbnail={{ file: thumbnail.file, preview: thumbnail.preview, saved: Boolean(form.thumbnail), inputRef: thumbnail.inputRef, onPick: thumbnail.setFile, onClear: clearThumbnail }}
                  author={{
                    name: form.author,
                    url: form.authorUrl,
                    icon: { file: authorIcon.file, preview: authorIcon.preview, saved: Boolean(form.authorIcon), inputRef: authorIcon.inputRef, onPick: authorIcon.setFile, onClear: clearAuthor },
                    onChange: patch => setForm({
                      ...(patch.name !== undefined ? { author: patch.name } : {}),
                      ...(patch.url !== undefined ? { authorUrl: patch.url } : {}),
                    }),
                  }}
                /></div>
              ) : (
                <label className="field-wide">Текст<textarea rows={7} value={form.description} maxLength={2000} onChange={e => setForm({ description: e.target.value })}/></label>
              )}
              {form.id && !form.published && <p className="hint field-wide">Шаблон сохранён. Отправьте его кнопкой «Отправить».</p>}
              {selectedSendings.length > 0 && (
                <details className="settings-details field-wide">
                  <summary>Отправления ({selectedSendings.length})</summary>
                  <div className="sending-list">
                    {selectedSendings.map(sending => {
                      const ch = channels.find(c => c.id === sending.channelId);
                      return (
                        <span key={sending.id} className="sending-item">#{ch?.name ?? sending.channelId} — {formatTime(sending.sentAt)}
                          {" "}
                          <button type="button" className="btn danger small icon-only" aria-label={`Удалить отправленную копию от ${formatTime(sending.sentAt)}`} disabled={busy} onClick={() => void removeSending(sending)}><Trash2 size={12}/></button>
                        </span>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>
          </div>
        </section>
      </div>
    </section>
  );
}
