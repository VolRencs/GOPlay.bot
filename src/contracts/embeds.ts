import { safeJson, asString } from "../lib/json.ts";
import { BRAND_ACCENT, colorNumberToHex, hexToColorNumber } from "../lib/colors.ts";

// Shared embed model for message and event composers; Discord limits live here.
export type EmbedField = { name: string; value: string; inline?: boolean };

type EmbedAuthor = { name?: string; url?: string; iconUrl?: string };

export type EmbedContent = { title?: string; description?: string; color?: number; footer?: { text?: string }; author?: EmbedAuthor; image?: { url?: string }; thumbnail?: { url?: string }; fields?: EmbedField[] };

export type EmbedPayload = EmbedContent;

export type DiscordEmbed = Omit<EmbedContent, "footer" | "author" | "image" | "thumbnail"> & {
  footer?: { text: string };
  author?: { name: string; url?: string; icon_url?: string };
  image?: { url: string };
  thumbnail?: { url: string };
};

// Discord limit: title + description + fields + footer + author must stay <= 6000.
export const EMBED_LIMITS = { title: 256, description: 4096, fields: 25, fieldName: 256, fieldValue: 1024, footer: 2048, authorName: 256, url: 2048, total: 6000 } as const;

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function innerText(value: unknown, key: "url" | "text"): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field.trim() || undefined : undefined;
}

const mediaUrl = (value: unknown) => innerText(value, "url");
const footerText = (value: unknown) => innerText(value, "text");

function cleanEmbedFields(value: unknown): { fields: EmbedField[]; halfFilled: boolean } {
  const raw = Array.isArray(value) ? value : [];
  const fields: EmbedField[] = [];
  let halfFilled = false;
  for (const entry of raw.slice(0, EMBED_LIMITS.fields + 1)) {
    const field = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const name = (typeof field.name === "string" ? field.name : "").trim().slice(0, EMBED_LIMITS.fieldName);
    const textValue = (typeof field.value === "string" ? field.value : "").trim().slice(0, EMBED_LIMITS.fieldValue);
    if (Boolean(name) !== Boolean(textValue)) halfFilled = true;
    if (name && textValue && fields.length < EMBED_LIMITS.fields) fields.push({ name, value: textValue, inline: Boolean(field.inline) });
  }
  return { fields, halfFilled };
}

export function normalizeEmbedContent(value: unknown): { content: EmbedContent; halfFilled: boolean } {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const { fields, halfFilled } = cleanEmbedFields(v.fields);
  const title = text(v.title)?.slice(0, EMBED_LIMITS.title);
  const description = text(v.description)?.slice(0, EMBED_LIMITS.description);
  const footer = footerText(v.footer)?.slice(0, EMBED_LIMITS.footer);
  const author = (v.author && typeof v.author === "object" ? v.author : {}) as Record<string, unknown>;
  const authorName = text(author.name)?.slice(0, EMBED_LIMITS.authorName);
  const authorUrl = text(author.url)?.slice(0, EMBED_LIMITS.url);
  const authorIcon = text(author.iconUrl)?.slice(0, EMBED_LIMITS.url);
  const thumbnail = mediaUrl(v.thumbnail)?.slice(0, EMBED_LIMITS.url);
  const image = mediaUrl(v.image)?.slice(0, EMBED_LIMITS.url);
  const color = typeof v.color === "number" && Number.isInteger(v.color) && v.color >= 0 && v.color <= 0xffffff ? v.color : undefined;
  return {
    content: {
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(color !== undefined ? { color } : {}),
      ...(footer ? { footer: { text: footer } } : {}),
      ...(authorName ? { author: { name: authorName, ...(authorUrl ? { url: authorUrl } : {}), ...(authorIcon ? { iconUrl: authorIcon } : {}) } } : {}),
      ...(thumbnail ? { thumbnail: { url: thumbnail } } : {}),
      ...(image ? { image: { url: image } } : {}),
      ...(fields.length ? { fields } : {}),
    },
    halfFilled,
  };
}

export function embedCharacterCount(content: EmbedContent): number {
  return (content.title?.length ?? 0)
    + (content.description?.length ?? 0)
    + (content.footer?.text?.length ?? 0)
    + (content.author?.name?.length ?? 0)
    + (content.fields ?? []).reduce((sum, field) => sum + field.name.length + field.value.length, 0);
}

// Keeps the last `preserve` fields (generated event fields) and drops user fields first.
export function fitEmbed(content: EmbedContent, preserve = 0): EmbedContent {
  const limit = EMBED_LIMITS.total;
  const fields = [...(content.fields ?? [])];
  while (fields.length > preserve && embedCharacterCount({ ...content, fields }) > limit) {
    fields.splice(fields.length - preserve - 1, 1);
  }
  const next = { ...content };
  if (fields.length) next.fields = fields;
  else delete next.fields;
  const over = () => embedCharacterCount(next) - limit;
  if (next.description && over() > 0) next.description = next.description.slice(0, Math.max(0, next.description.length - over()));
  if (next.footer?.text && over() > 0) next.footer = { text: next.footer.text.slice(0, Math.max(0, next.footer.text.length - over())) };
  if (next.author?.name && over() > 0) next.author = { ...next.author, name: next.author.name.slice(0, Math.max(0, next.author.name.length - over())) };
  if (!next.description) delete next.description;
  if (!next.footer?.text) delete next.footer;
  if (!next.author?.name) delete next.author;
  return next;
}

export function toDiscordEmbed(content: EmbedContent): DiscordEmbed {
  const { footer, author, image, thumbnail, fields, ...rest } = content;
  return {
    ...rest,
    ...(fields?.length ? { fields: fields.map(field => ({ ...field, inline: Boolean(field.inline) })) } : {}),
    ...(footer?.text ? { footer: { text: footer.text } } : {}),
    ...(author?.name ? { author: { name: author.name, ...(author.url ? { url: author.url } : {}), ...(author.iconUrl ? { icon_url: author.iconUrl } : {}) } } : {}),
    ...(image?.url ? { image: { url: image.url } } : {}),
    ...(thumbnail?.url ? { thumbnail: { url: thumbnail.url } } : {}),
  };
}

function parseEmbedJson(raw: string | null | undefined): EmbedContent {
  return normalizeEmbedContent(safeJson<unknown>(raw, {})).content;
}

export type EmbedDto = {
  id: number;
  name: string;
  payload: EmbedPayload;
  mode: "embed" | "text";
  channelId: string | null;
  messageId: string | null;
};

export type EmbedSendingDto = {
  id: number;
  embedId: number;
  channelId: string;
  messageId: string;
  sentAt: number;
};

export type EmbedsGetDto = { embeds: EmbedDto[]; sendings: EmbedSendingDto[] };

export type EmbedSource = {
  id: number;
  name: string;
  payload_json: string;
  mode: "embed" | "text";
  updated_at: number;
  channel_id: string | null;
  message_id: string | null;
};

export type EmbedSendingSource = {
  id: number;
  embed_id: number;
  channel_id: string;
  message_id: string;
  sent_at: number;
};

export function toDto(row: EmbedSource): EmbedDto {
  return {
    id: row.id,
    name: row.name,
    payload: parseEmbedJson(row.payload_json),
    mode: row.mode,
    channelId: row.channel_id,
    messageId: row.message_id,
  };
}

export function sendingToDto(row: EmbedSendingSource): EmbedSendingDto {
  return { id: row.id, embedId: row.embed_id, channelId: row.channel_id, messageId: row.message_id, sentAt: row.sent_at };
}

export type EmbedFieldsValue = { title: string; description: string; footer: string; fields: EmbedField[] };

export type EmbedForm = {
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

export const emptyEmbedForm = (): EmbedForm => ({
  published: false,
  name: "",
  mode: "embed",
  title: "",
  description: "",
  footer: "",
  author: "",
  authorUrl: "",
  authorIcon: "",
  color: BRAND_ACCENT,
  fields: [],
  image: "",
  thumbnail: "",
});

export function asEmbedFields(value: unknown): EmbedField[] {
  return Array.isArray(value)
    ? value.map(field => {
      const item = (field ?? {}) as { name?: unknown; value?: unknown; inline?: unknown };
      return { name: asString(item.name), value: asString(item.value), inline: Boolean(item.inline) };
    })
    : [];
}

export function embedFormFromItem(item: EmbedDto): EmbedForm {
  const payload = item.payload;
  return {
    id: item.id,
    published: Boolean(item.messageId),
    name: item.name,
    mode: item.mode,
    title: payload.title ?? "",
    description: payload.description ?? "",
    footer: payload.footer?.text ?? "",
    author: payload.author?.name ?? "",
    authorUrl: payload.author?.url ?? "",
    authorIcon: payload.author?.iconUrl ?? "",
    color: colorNumberToHex(payload.color),
    fields: (payload.fields ?? []).map(field => ({ ...field, inline: Boolean(field.inline) })),
    image: payload.image?.url ?? "",
    thumbnail: payload.thumbnail?.url ?? "",
  };
}

export function embedFormPayload(form: EmbedForm): EmbedPayload {
  return {
    title: form.title,
    description: form.description,
    color: hexToColorNumber(form.color),
    footer: { text: form.footer },
    ...(form.author.trim() ? {
      author: {
        name: form.author,
        ...(form.authorUrl.trim() ? { url: form.authorUrl.trim() } : {}),
        ...(form.authorIcon ? { iconUrl: form.authorIcon } : {}),
      },
    } : {}),
    fields: form.fields,
    image: { url: form.image },
    thumbnail: { url: form.thumbnail },
  };
}

export function embedPayloadAssets(payload: EmbedPayload | undefined) {
  return {
    image: payload?.image?.url ?? "",
    thumbnail: payload?.thumbnail?.url ?? "",
    authorIcon: payload?.author?.iconUrl ?? "",
  };
}

export function embedFormFromDraft(saved: Record<string, unknown>): { form: EmbedForm; pendingId?: number } | null {
  const savedId = typeof saved.id === "number" && Number.isInteger(saved.id) && saved.id > 0 ? saved.id : undefined;
  if (savedId === undefined && !Object.keys(saved).length) return null;
  const savedColor = asString(saved.color, BRAND_ACCENT);
  const form: EmbedForm = {
    ...(savedId !== undefined ? { id: savedId } : {}),
    published: savedId !== undefined && saved.published === true,
    name: asString(saved.name),
    mode: saved.mode === "text" ? "text" : "embed",
    title: asString(saved.title),
    description: asString(saved.description),
    footer: asString(saved.footer),
    author: asString(saved.author),
    authorUrl: asString(saved.authorUrl),
    authorIcon: asString(saved.authorIcon),
    color: /^#[0-9a-f]{6}$/i.test(savedColor) ? savedColor : BRAND_ACCENT,
    fields: asEmbedFields(saved.fields),
    image: asString(saved.image),
    thumbnail: asString(saved.thumbnail),
  };
  return savedId !== undefined ? { form, pendingId: savedId } : { form };
}
