import { after } from "./errors.ts";
import { assertBotToken } from "./guild-access.ts";
import { DiscordRateLimitError, deleteDiscordMessage, discordFetch } from "./discord-api.ts";
import { isSnowflake } from "./ids.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { deleteEmbedSendings, embedsQueries, stmt } from "../db/statements.ts";
import { ApiError, safeJson, stableJson } from "./json.ts";
import { commitGuildChange, recordDashboardChange, recordDashboardDiff } from "./dashboard-audit.ts";
import { AUDIT_SECTION } from "./labels.ts";
import { channelRef } from "./format.ts";
import { embedUploadPrefix, embedUploadsDir } from "./uploads.ts";
import { logger } from "./logger.ts";
import { BRAND_COLOR, colorNumberToHex } from "./colors.ts";
import { AssetError, cleanupUnusedEmbedImages, collectFormAssets, deleteUnusedEmbedImages, discordMessageBody, embedImageNames, persistUploadedAssets, reattachStoredAssets, removeUploadedAssets, type UploadAssetSet } from "./assets.ts";
import { embedCharacterCount, EMBED_LIMITS, normalizeEmbedContent, sendingToDto, toDiscordEmbed, toDto as toEmbedDto, type EmbedContent, type EmbedsGetDto } from "../contracts/embeds.ts";
import { CHANNEL_TYPES, ensureResources } from "./guild-resources.ts";

export type EmbedRequestData = { id?: number; saveOnly?: boolean; updateMessage?: boolean; name: string; channelId?: string; mode?: "embed" | "text"; payload: EmbedContent };

function payloadDisplay(payloadJson: string): Record<string, unknown> {
  const p = safeJson<Record<string, unknown>>(payloadJson, {});
  const fields = Array.isArray(p.fields) ? p.fields : [];
  const footer = p.footer as { text?: unknown } | undefined;
  const author = p.author as { name?: unknown } | undefined;
  const image = p.image as { url?: unknown } | undefined;
  const thumbnail = p.thumbnail as { url?: unknown } | undefined;
  return {
    "Заголовок": typeof p.title === "string" ? p.title : null,
    "Описание": typeof p.description === "string" ? p.description : null,
    "Цвет": typeof p.color === "number" ? colorNumberToHex(p.color) : null,
    "Футер": typeof footer?.text === "string" ? footer.text : null,
    "Автор": typeof author?.name === "string" ? author.name : null,
    "Изображение": typeof image?.url === "string" ? image.url : null,
    "Миниатюра": typeof thumbnail?.url === "string" ? thumbnail.url : null,
    "Поля": stableJson(fields),
  };
}

export function getEmbeds(guildId: string): EmbedsGetDto {
  return { embeds: embedsQueries.list.all(guildId).map(toEmbedDto), sendings: embedsQueries.sendings.all(guildId).map(sendingToDto) };
}

export async function verifyEmbedSendings(guildId: string): Promise<EmbedsGetDto> {
  assertBotToken();
  let sendings = embedsQueries.sendings.all(guildId);
  if (sendings.length > 0) {
    const stale: typeof sendings = [];
    const CONCURRENCY = 5;
    for (let i = 0; i < sendings.length; i += CONCURRENCY) {
      const chunk = sendings.slice(i, i + CONCURRENCY);
      const results = await Promise.allSettled(chunk.map(async (sending) => {
        try {
          const response = await discordFetch(`/channels/${sending.channel_id}/messages/${sending.message_id}`, { signal: AbortSignal.timeout(5000) });
          return response.status === 404 ? sending : null;
        } catch (error) {
          if (error instanceof DiscordRateLimitError) logger.warn("[EMBEDS] Discord rate limit", guildId, error.retryAfterMs);
          return null;
        }
      }));
      for (const result of results) if (result.status === "fulfilled" && result.value) stale.push(result.value);
      if (i + CONCURRENCY < sendings.length) await sleep(210);
    }
    if (stale.length > 0) {
      commitGuildChange(guildId, () => {
        for (const sending of stale) {
          stmt.embedDetach.run(Date.now(), guildId, sending.channel_id, sending.message_id);
          stmt.panelDelete.run(guildId, sending.channel_id, sending.message_id);
        }
        deleteEmbedSendings(guildId, stale.map(sending => sending.id));
      });
      const staleIds = new Set(stale.map(sending => sending.id));
      sendings = sendings.filter(sending => !staleIds.has(sending.id));
    }
  }
  return { embeds: embedsQueries.list.all(guildId).map(toEmbedDto), sendings: sendings.map(sendingToDto) };
}

async function restorePublishedEmbedMessage(guildId: string, current: { channel_id: string | null; message_id: string | null; mode: string; payload_json: string }): Promise<void> {
  if (!current.channel_id || !current.message_id) return;
  const payload = safeJson<EmbedContent | null>(current.payload_json, null);
  if (!payload) return;
  const targets = ["author", "thumbnail", "image"] as const;
  const stored = await reattachStoredAssets<(typeof targets)[number]>({
    targets,
    urlOf: target => target === "author" ? payload.author?.iconUrl : target === "image" ? payload.image?.url : payload.thumbnail?.url,
    skipTargets: [],
    prefix: embedUploadPrefix(guildId),
    dir: embedUploadsDir(guildId),
    setAsset: (target, url) => {
      if (target === "author" && payload.author) payload.author.iconUrl = url;
      else if (target === "thumbnail") payload.thumbnail = { url };
      else if (target === "image") payload.image = { url };
    },
    optional: true,
  });
  const bodyData = current.mode === "text"
    ? { content: payload.description ?? "", attachments: [], allowed_mentions: { parse: [] } }
    : { embeds: [toDiscordEmbed(payload)], attachments: [], allowed_mentions: { parse: [] } };
  const { body, headers } = discordMessageBody(bodyData, stored.assets);
  await discordFetch(`/channels/${current.channel_id}/messages/${current.message_id}`, { method: "PATCH", headers, body });
}

export async function saveEmbed(
  guildId: string,
  user: { id: string; name: string },
  form: FormData | null,
  data: EmbedRequestData,
): Promise<{ ok: true; id?: number; messageId?: string; payload: EmbedContent }> {
  if(!data||typeof data!=="object")throw new ApiError(400, "Некорректные данные сообщения.");
  if(!data.payload||typeof data.payload!=="object"||Array.isArray(data.payload))throw new ApiError(400, "Некорректные данные сообщения.");
  if(data.saveOnly!==undefined&&typeof data.saveOnly!=="boolean")throw new ApiError(400, "Некорректный режим сохранения.");
  if(data.updateMessage!==undefined&&typeof data.updateMessage!=="boolean")throw new ApiError(400, "Некорректный режим публикации.");
  if(data.mode!==undefined&&data.mode!=="embed"&&data.mode!=="text")throw new ApiError(400, "Некорректный режим сообщения.");
  if(data.id!==undefined&&(!Number.isInteger(data.id)||data.id<1))throw new ApiError(400, "Некорректный идентификатор шаблона.");
  if(typeof data.name!=="string"||!data.name.trim()||(!data.saveOnly&&!data.updateMessage&&!data.channelId)) throw new ApiError(400, data.saveOnly?"Укажите название шаблона":"Укажите название и канал");
  if(data.channelId&&!isSnowflake(data.channelId))throw new ApiError(400, "Некорректный канал.");
  if(data.name.trim().length>100)throw new ApiError(400, "Название шаблона не должно превышать 100 символов.");
  const normalized=normalizeEmbedContent(data.payload);
  if(normalized.halfFilled)throw new ApiError(400, "Заполните и заголовок, и текст каждого поля или очистите поле полностью.");
  const payload: EmbedContent={...normalized.content,color:normalized.content.color??BRAND_COLOR};
  if(embedCharacterCount(payload)>EMBED_LIMITS.total)throw new ApiError(400, "Сообщение слишком большое для Discord: сократите текст или количество полей.");
  type EmbedTarget = "author" | "thumbnail" | "image";
  const setAsset=(target:EmbedTarget,url:string)=>{if(target==="author"&&payload.author)payload.author.iconUrl=url;if(target==="thumbnail")payload.thumbnail={url};if(target==="image")payload.image={url};};
  let uploads: UploadAssetSet<EmbedTarget>;
  try {
    uploads=await collectFormAssets<EmbedTarget>({
      form,
      specs:[{formKey:"authorFile",target:"author"},{formKey:"thumbnailFile",target:"thumbnail"},{formKey:"imageFile",target:"image"}],
      targets:["author","image","thumbnail"],
      urlOf:target=>target==="author"?payload.author?.iconUrl:target==="image"?payload.image?.url:payload.thumbnail?.url,
      prefix:embedUploadPrefix(guildId),
      dir:embedUploadsDir(guildId),
      setAsset,
    });
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    throw new ApiError(400, error.message);
  }
  const { assets, originals } = uploads;
  const persistAssets=async()=>persistUploadedAssets(embedUploadsDir(guildId),embedUploadPrefix(guildId),assets,originals,setAsset);
  const mode=data.mode==="text"?"text":"embed";
  if(mode==="text"&&(payload.description?.length??0)>2000)throw new ApiError(400, "Текст сообщения не должен превышать 2000 символов.");
  if(data.saveOnly) {
    if (data.channelId) {
      await ensureResources(guildId, { channels: { ids: [data.channelId], types: CHANNEL_TYPES.text } });
    }
    const before=data.id?embedsQueries.byId.get(data.id,guildId):undefined;
    if (data.id && !before) throw new ApiError(404, "Шаблон не найден.");
    const previousFilenames = before ? embedImageNames(before.payload_json, guildId) : [];
    let saved = "";
    let result;
    try {
      await persistAssets();
      saved = JSON.stringify(payload);
      result=commitGuildChange(guildId, () => {
        const written = data.id
          ? embedsQueries.saveUpdate.run(data.name.trim(),saved,mode,data.channelId||null,data.channelId||null,data.channelId||null,Date.now(),data.id,guildId)
          : embedsQueries.saveInsert.run(guildId,data.name.trim(),saved,data.channelId||null,mode,Date.now());
        if (data.id && written.changes === 0) throw new ApiError(404, "Шаблон не найден.");
        return written;
      }, () => {
        if(before) recordDashboardDiff(guildId,user,AUDIT_SECTION.embeds,`Шаблон «${data.name.trim()}»: `,
          {"Название":before.name,"Режим":before.mode==="text"?"текст":"embed",...payloadDisplay(before.payload_json)},
          {"Название":data.name.trim(),"Режим":mode==="text"?"текст":"embed",...payloadDisplay(saved)},
          {"Поля":"изменены"}, true);
        else recordDashboardChange(guildId,user,AUDIT_SECTION.embeds,`Создан шаблон «${data.name.trim()}» (${mode === "text" ? "текст" : "embed"})`, true);
      });
    } catch (error) {
      await removeUploadedAssets(embedUploadsDir(guildId), assets, originals);
      throw error;
    }
    after(() => cleanupUnusedEmbedImages(guildId));
    after(() => deleteUnusedEmbedImages(guildId, previousFilenames));
    return { ok: true, id: data.id ?? Number(result.lastInsertRowid), payload };
  }
  const current=data.id?embedsQueries.byId.get(data.id,guildId):undefined;
  if(data.id&&!current)throw new ApiError(404, "Шаблон не найден.");
  if(data.updateMessage&&(!current?.channel_id||!current.message_id))throw new ApiError(400, "Сначала отправьте шаблон в канал — обновлять пока нечего.");
  const channelId=data.updateMessage?current!.channel_id!:data.channelId!; assertBotToken();
  await ensureResources(guildId, { channels: { ids: [channelId], types: CHANNEL_TYPES.text } });
  const discordPayload=toDiscordEmbed(payload);
  const bodyData=mode==="text"
    ? { content: payload.description ?? "", ...(data.updateMessage ? { attachments: [] } : {}), allowed_mentions: { parse: [] } }
    : { embeds: [discordPayload], ...(data.updateMessage ? { attachments: [] } : {}), allowed_mentions: { parse: [] } };
  const { body, headers } = discordMessageBody(bodyData, assets);
  const previousFilenames = current ? embedImageNames(current.payload_json, guildId) : [];
  try {
    await persistAssets();
  } catch (error) {
    await removeUploadedAssets(embedUploadsDir(guildId), assets, originals);
    throw error;
  }
  const endpoint=`/channels/${channelId}/messages${data.updateMessage?`/${current!.message_id}`:""}`;
  const sent = await discordFetch(endpoint, { method: data.updateMessage ? "PATCH" : "POST", headers, body }).catch(() => null);
  const sendError = data.updateMessage ? "Не удалось обновить опубликованное сообщение" : "Не удалось отправить сообщение в выбранный канал";
  if (!sent?.ok) {
    await removeUploadedAssets(embedUploadsDir(guildId), assets, originals);
    throw new ApiError(502, sendError);
  }
  const message = await sent.json().catch(() => null) as { id?: string } | null;
  if (!message?.id) {
    await removeUploadedAssets(embedUploadsDir(guildId), assets, originals);
    throw new ApiError(502, sendError);
  }
  const messageId = message.id;
  let persisted = "";
  try {
    persisted = JSON.stringify(payload);
    commitGuildChange(guildId, () => {
      const result=data.id
        ? embedsQueries.publishUpdate.run(data.name.trim(),persisted,channelId,messageId,mode,Date.now(),data.id,guildId)
        : embedsQueries.publishInsert.run(guildId,data.name.trim(),persisted,channelId,messageId,mode,Date.now());
      if(!data.updateMessage){const embedId=data.id??Number(result.lastInsertRowid);embedsQueries.sendingInsert.run(guildId,embedId,channelId,messageId,Date.now());}
    }, () => {
      if(current) recordDashboardDiff(guildId,user,AUDIT_SECTION.embeds,`Шаблон «${data.name.trim()}» ${data.updateMessage ? "обновлён" : "отправлен заново"}: `,
        {"Название":current.name,"Режим":current.mode==="text"?"текст":"embed","Канал":current.channel_id?channelRef(current.channel_id):null,...payloadDisplay(current.payload_json)},
        {"Название":data.name.trim(),"Режим":mode==="text"?"текст":"embed","Канал":channelRef(channelId),...payloadDisplay(persisted)},
        {"Поля":"изменены"}, true);
      else recordDashboardChange(guildId,user,AUDIT_SECTION.embeds,`Опубликован шаблон «${data.name.trim()}» в канале ${channelRef(channelId)}`, true);
    });
  } catch (error) {
    if (data.updateMessage && current) {
      await restorePublishedEmbedMessage(guildId, current).catch(restoreError => logger.warn("[EMBEDS] Не удалось восстановить сообщение после ошибки сохранения", guildId, restoreError));
    } else {
      await discordFetch(`/channels/${channelId}/messages/${messageId}`, { method: "DELETE" }).catch(() => null);
    }
    await removeUploadedAssets(embedUploadsDir(guildId), assets, originals);
    throw error;
  }
  after(() => cleanupUnusedEmbedImages(guildId));
  after(() => deleteUnusedEmbedImages(guildId, previousFilenames));
  return { ok: true, messageId, payload };
}

export async function deleteEmbed(
  guildId: string,
  user: { id: string; name: string },
  searchParams: URLSearchParams,
): Promise<{ ok: true; detached?: boolean; warning?: string }> {
  const sendingId = Number(searchParams.get("sendingId"));
  const id = Number(searchParams.get("id"));
  if (Number.isInteger(sendingId) && sendingId > 0) {
    const sending = embedsQueries.sendingById.get(sendingId, guildId);
    if (!sending) throw new ApiError(404, "Отправка не найдена.");
    assertBotToken();
    if (!(await deleteDiscordMessage(sending.channel_id, sending.message_id))) throw new ApiError(502, "Не удалось удалить сообщение в Discord.");
    const detached = commitGuildChange(guildId, () => {
      const changed = Number(stmt.embedDetach.run(Date.now(), guildId, sending.channel_id, sending.message_id).changes);
      stmt.panelDelete.run(guildId, sending.channel_id, sending.message_id);
      embedsQueries.sendingDelete.run(sendingId, guildId);
      return changed > 0;
    }, () => recordDashboardChange(guildId, user, AUDIT_SECTION.embeds, `Удалено отправленное сообщение embed в канале ${channelRef(sending.channel_id)}`));
    return { ok: true, detached };
  }
  if(!Number.isInteger(id)||id<1)throw new ApiError(400, "Некорректный идентификатор сообщения.");
  const item=embedsQueries.byId.get(id,guildId);
  if(!item)throw new ApiError(404, "Сообщение не найдено.");
  const targets = new Map<string,{channel_id:string;message_id:string}>();
  for (const sending of embedsQueries.sendingsByEmbed.all(guildId,id)) targets.set(`${sending.channel_id}:${sending.message_id}`,sending);
  if (item.channel_id && item.message_id) targets.set(`${item.channel_id}:${item.message_id}`,{channel_id:item.channel_id,message_id:item.message_id});
  if (targets.size) {
    assertBotToken();
  }
  let failed = 0;
  for (const target of targets.values()) {
    if (!(await deleteDiscordMessage(target.channel_id, target.message_id))) failed++;
  }
  const previousFilenames = embedImageNames(item.payload_json, guildId);
  commitGuildChange(guildId, () => {
    for (const target of targets.values()) stmt.panelDelete.run(guildId,target.channel_id,target.message_id);
    embedsQueries.delete.run(id,guildId);
  }, () => recordDashboardChange(guildId, user, AUDIT_SECTION.embeds, `Удалён шаблон «${item.name}»${failed ? ` (не удалено сообщений: ${failed})` : ""}`));
  after(() => cleanupUnusedEmbedImages(guildId));
  if (!failed) after(() => deleteUnusedEmbedImages(guildId, previousFilenames));
  return { ok: true, ...(failed ? { warning: `Не удалось удалить сообщений в Discord: ${failed}. Шаблон удалён из панели.` } : {}) };
}
