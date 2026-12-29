import { after } from "#lib/errors.ts";
import { guildRoute, requireBotToken } from "#lib/guild-access.ts";
import { DiscordRateLimitError, deleteDiscordMessage, discordFetch } from "#lib/discord-api.ts";
import { isSnowflake } from "#lib/ids.ts";
import { readFormDataJson } from "#lib/http.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { withTransaction } from "#db/database.ts";
import { deleteEmbedSendings, embedsQueries, stmt } from "#db/statements.ts";
import { json, jsonError, safeJson, stableJson } from "#lib/json.ts";
import { recordDashboardChange, recordDashboardDiff } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/labels.ts";
import { channelRef } from "#lib/format.ts";
import { embedUploadPrefix, embedUploadsDir, rejectOversized } from "#lib/uploads.ts";
import { logger } from "#lib/logger.ts";
import { BRAND_COLOR, colorNumberToHex } from "#lib/colors.ts";
import { AssetError, cleanupUnusedEmbedImages, collectFormAssets, deleteUnusedEmbedImages, discordMessageBody, embedImageNamesForGuild, persistUploadedAssets, reattachStoredAssets, removeUploadedAssets, type UploadAssetSet } from "#lib/assets.ts";
import { embedCharacterCount, EMBED_LIMITS, normalizeEmbedContent, sendingToDto, toDiscordEmbed, toDto as toEmbedDto, type EmbedContent, type EmbedsGetDto } from "#contracts/embeds.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";
import { bumpSettingsVersion } from "#lib/settings-cache.ts";

type RequestData = { id?: number; saveOnly?: boolean; updateMessage?: boolean; name: string; channelId?: string; mode?: "embed" | "text"; payload: EmbedContent };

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

function embedsDto(guildId: string): EmbedsGetDto {
  return { embeds: embedsQueries.list.all(guildId).map(toEmbedDto), sendings: embedsQueries.sendings.all(guildId).map(sendingToDto) };
}

async function verifySendings(guildId: string): Promise<EmbedsGetDto> {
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
      withTransaction(() => {
        for (const sending of stale) {
          stmt.embedDetach.run(Date.now(), guildId, sending.channel_id, sending.message_id);
          stmt.panelDelete.run(guildId, sending.channel_id, sending.message_id);
        }
        deleteEmbedSendings(guildId, stale.map(sending => sending.id));
        bumpSettingsVersion(guildId);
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
    ? { content: payload.description ?? "", allowed_mentions: { parse: [] } }
    : { embeds: [toDiscordEmbed(payload)], allowed_mentions: { parse: [] } };
  const { body, headers } = discordMessageBody(bodyData, stored.assets);
  await discordFetch(`/channels/${current.channel_id}/messages/${current.message_id}`, { method: "PATCH", headers, body });
}

export const GET = guildRoute(async (_request, { guildId }) => {
  return json<EmbedsGetDto>(embedsDto(guildId));
});

export const PATCH = guildRoute(async (_request, { guildId }) => {
  const tokenError = requireBotToken();
  if (tokenError) return tokenError;
  return json<EmbedsGetDto>(await verifySendings(guildId));
});

export const POST = guildRoute(async (request, { guildId, user }) => {
  const oversized=rejectOversized(request); if(oversized) return oversized;
  const parsedBody=await readFormDataJson<RequestData>(request);
  if(!parsedBody)return jsonError("Не удалось прочитать данные сообщения. Попробуйте выбрать изображение заново.");
  const { form, data } = parsedBody;
  if(!data||typeof data!=="object")return jsonError("Некорректные данные сообщения.");
  if(!data.payload||typeof data.payload!=="object"||Array.isArray(data.payload))return jsonError("Некорректные данные сообщения.");
  if(data.saveOnly!==undefined&&typeof data.saveOnly!=="boolean")return jsonError("Некорректный режим сохранения.");
  if(data.updateMessage!==undefined&&typeof data.updateMessage!=="boolean")return jsonError("Некорректный режим публикации.");
  if(data.mode!==undefined&&data.mode!=="embed"&&data.mode!=="text")return jsonError("Некорректный режим сообщения.");
  if(data.id!==undefined&&(!Number.isInteger(data.id)||data.id<1))return jsonError("Некорректный идентификатор шаблона.");
  if(typeof data.name!=="string"||!data.name.trim()||(!data.saveOnly&&!data.updateMessage&&!data.channelId)) return jsonError(data.saveOnly?"Укажите название шаблона":"Укажите название и канал");
  if(data.channelId&&!isSnowflake(data.channelId))return jsonError("Некорректный канал.");
  if(data.name.trim().length>100)return jsonError("Название шаблона не должно превышать 100 символов.");
  const normalized=normalizeEmbedContent(data.payload);
  if(normalized.halfFilled)return jsonError("Заполните и заголовок, и текст каждого поля или очистите поле полностью.");
  const payload: EmbedContent={...normalized.content,color:normalized.content.color??BRAND_COLOR};
  if(embedCharacterCount(payload)>EMBED_LIMITS.total)return jsonError("Сообщение слишком большое для Discord: сократите текст или количество полей.");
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
    return jsonError(error.message);
  }
  const { assets, originals } = uploads;
  const persistAssets=async()=>persistUploadedAssets(embedUploadsDir(guildId),embedUploadPrefix(guildId),assets,originals,setAsset);
  const mode=data.mode==="text"?"text":"embed";
  if(mode==="text"&&(payload.description?.length??0)>2000)return jsonError("Текст сообщения не должен превышать 2000 символов.");
  if(data.saveOnly) {
    if (data.channelId) {
      const channelCheck = await validateResources(guildId, { channels: { ids: [data.channelId], types: CHANNEL_TYPES.text } });
      if (!channelCheck.ok) return resourceError(channelCheck);
    }
    const before=data.id?embedsQueries.byId.get(data.id,guildId):undefined;
    if (data.id && !before) return jsonError("Шаблон не найден.", 404);
    const previousFilenames = before ? embedImageNamesForGuild(before.payload_json, guildId) : [];
    const saved=JSON.stringify(payload);
    let result;
    try {
      await persistAssets();
      result=withTransaction(() => {
        const written=data.id
          ? embedsQueries.saveUpdate.run(data.name.trim(),saved,mode,data.channelId||null,data.channelId||null,data.channelId||null,Date.now(),data.id,guildId)
          : embedsQueries.saveInsert.run(guildId,data.name.trim(),saved,data.channelId||null,mode,Date.now());
        if (!data.id || written.changes > 0) bumpSettingsVersion(guildId);
        return written;
      });
    } catch (error) {
      await removeUploadedAssets(embedUploadsDir(guildId), assets, originals);
      throw error;
    }
    if (data.id && result.changes === 0) {
      await removeUploadedAssets(embedUploadsDir(guildId), assets, originals);
      return jsonError("Шаблон не найден.", 404);
    }
    after(() => cleanupUnusedEmbedImages(guildId));
    after(() => deleteUnusedEmbedImages(guildId, previousFilenames));
    if(before) recordDashboardDiff(guildId,user,AUDIT_SECTION.embeds,`Шаблон «${data.name.trim()}»: `,
      {"Название":before.name,"Режим":before.mode==="text"?"текст":"embed",...payloadDisplay(before.payload_json)},
      {"Название":data.name.trim(),"Режим":mode==="text"?"текст":"embed",...payloadDisplay(saved)},
      {"Поля":"изменены"});
    else recordDashboardChange(guildId,user,AUDIT_SECTION.embeds,`Создан шаблон «${data.name.trim()}» (${mode === "text" ? "текст" : "embed"})`);
    return json({ok:true,id:data.id??Number(result.lastInsertRowid),payload});
  }
  const current=data.id?embedsQueries.byId.get(data.id,guildId):undefined;
  if(data.id&&!current)return jsonError("Шаблон не найден.",404);
  if(data.updateMessage&&(!current?.channel_id||!current.message_id))return jsonError("Сначала отправьте шаблон в канал — обновлять пока нечего.");
  const channelId=data.updateMessage?current!.channel_id!:data.channelId!; const tokenError=requireBotToken(); if(tokenError)return tokenError;
  const channelCheck = await validateResources(guildId, { channels: { ids: [channelId], types: CHANNEL_TYPES.text } });
  if (!channelCheck.ok) return resourceError(channelCheck);
  const discordPayload=toDiscordEmbed(payload);
  const bodyData=mode==="text"?{content:payload.description??"",allowed_mentions:{parse:[]}}:{embeds:[discordPayload],allowed_mentions:{parse:[]}};
  const { body, headers } = discordMessageBody(bodyData, assets);
  const previousFilenames = current ? embedImageNamesForGuild(current.payload_json, guildId) : [];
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
    return jsonError(sendError, 502);
  }
  const message = await sent.json().catch(() => null) as { id?: string } | null;
  if (!message?.id) {
    await removeUploadedAssets(embedUploadsDir(guildId), assets, originals);
    return jsonError(sendError, 502);
  }
  const messageId = message.id;
  let persisted = "";
  try {
    persisted = JSON.stringify(payload);
    withTransaction(() => {
      const result=data.id
        ? embedsQueries.publishUpdate.run(data.name.trim(),persisted,channelId,messageId,mode,Date.now(),data.id,guildId)
        : embedsQueries.publishInsert.run(guildId,data.name.trim(),persisted,channelId,messageId,mode,Date.now());
      if(!data.updateMessage){const embedId=data.id??Number(result.lastInsertRowid);embedsQueries.sendingInsert.run(guildId,embedId,channelId,messageId,Date.now());}
      bumpSettingsVersion(guildId);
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
  if(current) recordDashboardDiff(guildId,user,AUDIT_SECTION.embeds,`Шаблон «${data.name.trim()}» ${data.updateMessage ? "обновлён" : "отправлен заново"}: `,
    {"Название":current.name,"Режим":current.mode==="text"?"текст":"embed","Канал":current.channel_id?channelRef(current.channel_id):null,...payloadDisplay(current.payload_json)},
    {"Название":data.name.trim(),"Режим":mode==="text"?"текст":"embed","Канал":channelRef(channelId),...payloadDisplay(persisted)},
    {"Поля":"изменены"});
  else recordDashboardChange(guildId,user,AUDIT_SECTION.embeds,`Опубликован шаблон «${data.name.trim()}» в канале ${channelRef(channelId)}`);
  return json({ok:true,messageId,payload});
});

export const DELETE = guildRoute(async (request, { guildId, user }) => {
  const url=new URL(request.url); const sendingId=Number(url.searchParams.get("sendingId")); const id=Number(url.searchParams.get("id"));
  if (Number.isInteger(sendingId) && sendingId > 0) {
    const sending = embedsQueries.sendingById.get(sendingId, guildId);
    if (!sending) return jsonError("Отправка не найдена.", 404);
    const tokenError = requireBotToken();
    if (tokenError) return tokenError;
    if (!(await deleteDiscordMessage(sending.channel_id, sending.message_id))) return jsonError("Не удалось удалить сообщение в Discord.", 502);
    const detached = withTransaction(() => {
      const changed = Number(stmt.embedDetach.run(Date.now(), guildId, sending.channel_id, sending.message_id).changes);
      stmt.panelDelete.run(guildId, sending.channel_id, sending.message_id);
      bumpSettingsVersion(guildId);
      embedsQueries.sendingDelete.run(sendingId, guildId);
      return changed > 0;
    });
    recordDashboardChange(guildId, user, AUDIT_SECTION.embeds, `Удалено отправленное сообщение embed в канале ${channelRef(sending.channel_id)}`);
    return json({ ok: true, detached });
  }
  if(!Number.isInteger(id)||id<1)return jsonError("Некорректный идентификатор сообщения.");
  const item=embedsQueries.byId.get(id,guildId);
  if(!item)return jsonError("Сообщение не найдено.", 404);
  const targets = new Map<string,{channel_id:string;message_id:string}>();
  for (const sending of embedsQueries.sendingsByEmbed.all(guildId,id)) targets.set(`${sending.channel_id}:${sending.message_id}`,sending);
  if (item.channel_id && item.message_id) targets.set(`${item.channel_id}:${item.message_id}`,{channel_id:item.channel_id,message_id:item.message_id});
  if (targets.size) {
    const tokenError = requireBotToken();
    if (tokenError) return tokenError;
  }
  let failed = 0;
  for (const target of targets.values()) {
    if (!(await deleteDiscordMessage(target.channel_id, target.message_id))) failed++;
  }
  const previousFilenames = embedImageNamesForGuild(item.payload_json, guildId);
  withTransaction(() => {
    for (const target of targets.values()) stmt.panelDelete.run(guildId,target.channel_id,target.message_id);
    embedsQueries.delete.run(id,guildId);
    bumpSettingsVersion(guildId);
  });
  after(() => cleanupUnusedEmbedImages(guildId));
  if (!failed) after(() => deleteUnusedEmbedImages(guildId, previousFilenames));
  recordDashboardChange(guildId, user, AUDIT_SECTION.embeds, `Удалён шаблон «${item.name}»${failed ? ` (не удалено сообщений: ${failed})` : ""}`);
  return json({ok:true, ...(failed ? { warning: `Не удалось удалить сообщений в Discord: ${failed}. Шаблон удалён из панели.` } : {})});
});
