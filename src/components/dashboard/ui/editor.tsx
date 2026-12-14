"use client";

import type { ReactNode, Ref } from "react";
import { ArrowDown, ArrowRight, Image, User } from "lucide-react";
import { EMBED_LIMITS } from "#contracts/embeds.ts";
import type { EmbedField, ServerEmoji } from "../types.ts";
import { ColorRow, ToggleRow } from "./primitives.tsx";
import { EmojiPicker } from "./overlays.tsx";

type EmbedFieldsValue = { title: string; description: string; footer: string; fields: EmbedField[] };

export function EmojiField({ value, onChange, serverEmojis }: { value: string; onChange: (value: string) => void; serverEmojis: ServerEmoji[] }) {
  return (
    <div className="role-emoji-field">
      <span className="field-label">Эмодзи</span>
      <EmojiPicker value={value} onChange={onChange} serverEmojis={serverEmojis}/>
    </div>
  );
}

function FieldsEditor({ fields, onChange }: { fields: EmbedField[]; onChange: (fields: EmbedField[]) => void }) {
  return (
    <div className="embed-fields">
      <div className="section-title"><strong>Поля</strong></div>
      {fields.map((field, index) => (
        <div className="field-row-simple" key={index}>
          <input value={field.name} maxLength={EMBED_LIMITS.fieldName} placeholder="Заголовок" aria-label={`Заголовок поля ${index + 1}`} onChange={e => onChange(fields.with(index, { ...field, name: e.target.value }))}/>
          <textarea rows={2} value={field.value} maxLength={EMBED_LIMITS.fieldValue} placeholder="Текст" aria-label={`Текст поля ${index + 1}`} onChange={e => onChange(fields.with(index, { ...field, value: e.target.value }))}/>
          <div className="field-actions">
            <button
              type="button"
              className="btn secondary small"
              onClick={() => onChange(fields.with(index, { ...field, inline: !field.inline }))}
              title={field.inline ? "Поле в одну строку — идёт вбок. Нажмите, чтобы поставить в столбик." : "Поле столбиком — идёт вниз. Нажмите, чтобы поставить в одну строку."}
              aria-label={field.inline ? "Поле в одну строку" : "Поле столбиком"}
            >
              {field.inline ? <ArrowRight size={16}/> : <ArrowDown size={16}/>}
            </button>
            <button type="button" className="btn danger small" onClick={() => onChange(fields.filter((_, n) => n !== index))}>Удалить</button>
          </div>
        </div>
      ))}
      <button type="button" className="btn secondary" disabled={fields.length >= EMBED_LIMITS.fields} onClick={() => onChange([...fields, { name: "", value: "", inline: false }])}>Добавить поле</button>
    </div>
  );
}

function EmbedTextUsage({ value }: { value: string }) {
  const used = value.length;
  const max = EMBED_LIMITS.description;
  return <div className={used > max * .9 ? "embed-usage is-near" : "embed-usage"} aria-label={`Использовано ${used} из ${max} символов основного текста`}>
    <div className="embed-usage-head"><span>Основной текст</span><output>{used} / {max}</output></div>
    <div className="embed-usage-track"><i style={{ width: `${Math.min(100, used / max * 100)}%` }}/></div>
  </div>;
}

function EmbedFields({ value, onChange }: { value: EmbedFieldsValue; onChange: (patch: Partial<EmbedFieldsValue>) => void }) {
  return <>
    <input className="embed-title-input" value={value.title} maxLength={EMBED_LIMITS.title} placeholder="Заголовок" aria-label="Заголовок embed" onChange={e => onChange({ title: e.target.value })}/>
    <textarea className="embed-description-input" rows={6} value={value.description} maxLength={EMBED_LIMITS.description} placeholder="Описание" aria-label="Описание embed" onChange={e => onChange({ description: e.target.value })}/>
    <EmbedTextUsage value={value.description}/>
    <FieldsEditor fields={value.fields} onChange={fields => onChange({ fields })}/>
    <input className="embed-footer-input" value={value.footer} maxLength={EMBED_LIMITS.footer} placeholder="Футер" aria-label="Футер embed" onChange={e => onChange({ footer: e.target.value })}/>
  </>;
}

type EmbedMediaSlot = {
  file: File | null;
  preview: string;
  saved: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onPick: (file: File | null) => void;
  onClear: () => void;
};

function MediaField({ icon, label, file, previewUrl, saved, onPick, onClear, ref, clearLabel = "Удалить" }: { icon: ReactNode; label: string; file: File | null; previewUrl: string; saved: boolean; onPick: (file: File | null) => void; onClear: () => void; ref?: Ref<HTMLInputElement>; clearLabel?: string }) {
  return (
    <div className="media-upload-wrap">
      <label className="media-upload">
        {icon}
        <span>{label}</span>
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => onPick(e.target.files?.[0] ?? null)}/>
        <em>{file?.name ?? (saved ? "Сохранено — заменить" : "PNG, JPG, GIF")}</em>
        {previewUrl && <img className="media-preview" src={previewUrl} alt=""/>}
      </label>
      {(saved || file) && <button type="button" className="btn danger small media-remove" onClick={onClear} aria-label={`${clearLabel}: ${label}`}>{clearLabel}</button>}
    </div>
  );
}

function EmbedMediaFields({ image, thumbnail }: { image: EmbedMediaSlot; thumbnail: EmbedMediaSlot }) {
  return <div className="embed-bottom">
    <MediaField icon={<Image size={18}/>} label="Основное изображение" file={image.file} previewUrl={image.preview} saved={image.saved} onPick={image.onPick} onClear={image.onClear} {...(image.inputRef ? { ref: image.inputRef } : {})} clearLabel="Удалить изображение"/>
    <MediaField icon={<Image size={18}/>} label="Миниатюра" file={thumbnail.file} previewUrl={thumbnail.preview} saved={thumbnail.saved} onPick={thumbnail.onPick} onClear={thumbnail.onClear} {...(thumbnail.inputRef ? { ref: thumbnail.inputRef } : {})} clearLabel="Удалить миниатюру"/>
  </div>;
}

type EmbedAuthorEditor = {
  name: string;
  url: string;
  icon: EmbedMediaSlot;
  onChange: (patch: { name?: string; url?: string }) => void;
};

type EmbedComposerProps = {
  color: string;
  onColorChange: (color: string) => void;
  value: EmbedFieldsValue;
  onChange: (patch: Partial<EmbedFieldsValue>) => void;
  image: EmbedMediaSlot;
  thumbnail: EmbedMediaSlot;
  author?: EmbedAuthorEditor;
  timestamp?: { checked: boolean; onChange: (checked: boolean) => void };
};

export function EmbedComposer({ color, onColorChange, value, onChange, image, thumbnail, author, timestamp }: EmbedComposerProps) {
  return <div className="embed-form" style={{ borderLeftColor: color }}>
    <ColorRow color={color} onChange={onColorChange}/>
    {timestamp && <ToggleRow label="Показывать дату события в сообщении (Discord @time)" checked={timestamp.checked} onChange={timestamp.onChange}/>}
    {author && <div className="embed-author-row">
      <input value={author.name} maxLength={EMBED_LIMITS.authorName} placeholder="Имя автора" aria-label="Имя автора embed" onChange={event => author.onChange({ name: event.target.value })}/>
      {author.name && (
        <>
          <input value={author.url} maxLength={EMBED_LIMITS.url} placeholder="Ссылка автора https://…" aria-label="Ссылка автора embed" onChange={event => author.onChange({ url: event.target.value })}/>
          <MediaField icon={<User size={18}/>} label="Иконка автора" file={author.icon.file} previewUrl={author.icon.preview} saved={author.icon.saved} onPick={author.icon.onPick} onClear={author.icon.onClear} {...(author.icon.inputRef ? { ref: author.icon.inputRef } : {})}/>
        </>
      )}
    </div>}
    <EmbedFields value={value} onChange={onChange}/>
    <EmbedMediaFields image={image} thumbnail={thumbnail}/>
  </div>;
}
