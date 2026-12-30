import { after } from "../errors.ts";
import { logger } from "../logger.ts";
import { assertBotToken, hasBotToken } from "../discord-api.ts";
import { guildMemberNamesFor } from "../discord-members.ts";
import { deleteDiscordMessage, discordFetch } from "../discord-api.ts";
import { isSnowflake } from "../ids.ts";
import { ApiError, stableJson } from "../json.ts";
import { recordDashboardChange, recordDashboardDiff } from "../dashboard-audit.ts";
import { AUDIT_SECTION, eventStatusMeta } from "../labels.ts";
import { channelRef, formatTime, roleRef, userRef } from "../format.ts";
import { guildLang } from "../i18n.ts";
import { eventUploadPrefix, eventUploadsDir } from "../uploads.ts";
import { AssetError, cleanupUnusedEventImages, collectFormAssets, deleteUnusedEventImages, discordMessageBody, eventImageNames, persistUploadedAssets, reattachEventImages, removeUploadedAssets, setEmbedAsset, type StoredAsset, type UploadAssetSet } from "../assets.ts";
import { applyEventRole, clampEventInput, deleteEvent, eventCounts, eventParticipants, getEventInGuild, insertEvent, listEventsPage, nextScheduledEvent, removeParticipant, updateEvent, updateEventMessage } from "./store.ts";
import { eventButtonPayloads, parseEventButtons, parseEventEmbed, parseEventRecurrence, parseEventReminders, renderEventButtons, renderEventEmbed, renderableOf } from "./store.ts";
import type { EventEmbedPayload, EventRow, RenderableEvent, RenderedEventButton } from "../../contracts/events.ts";
import type { EventInputDto, EventListDto } from "../../contracts/events.ts";
import { CHANNEL_TYPES, ensureResources } from "../guild-resources.ts";

type EventImageTarget = "thumbnail" | "image";

const statusLabel = (status: string) => eventStatusMeta[status]?.label.ru ?? status;

type AuditEventFields = {
  scheduledAt: number;
  channelId: string;
  status: string;
  maxParticipants: number;
  registrationEnabled: boolean;
  waitlistEnabled: boolean;
  eventRoleId: string | null;
  reminders: number[];
  recurrence: unknown;
  embed: unknown;
  buttons: unknown;
};

function eventAuditView(event: AuditEventFields) {
  return {
    "Время": formatTime(event.scheduledAt),
    "Канал": channelRef(event.channelId),
    "Статус": statusLabel(event.status),
    "Лимит участников": event.maxParticipants > 0 ? event.maxParticipants : "без лимита",
    "Регистрация": event.registrationEnabled,
    "Очередь ожидания": event.waitlistEnabled,
    "Роль события": event.eventRoleId ? roleRef(event.eventRoleId) : null,
    "Напоминания": event.reminders.map(minutes => `${minutes} мин`),
    "Повтор": stableJson(event.recurrence),
    "Сообщение": stableJson(event.embed),
    "Кнопки": stableJson(event.buttons),
  };
}

function auditView(event: EventRow | EventInputDto) {
  if ("scheduled_at" in event) return eventAuditView({
    scheduledAt: event.scheduled_at,
    channelId: event.channel_id,
    status: event.status,
    maxParticipants: event.max_participants,
    registrationEnabled: Boolean(event.registration_enabled),
    waitlistEnabled: Boolean(event.waitlist_enabled),
    eventRoleId: event.event_role_id,
    reminders: parseEventReminders(event.reminders_json),
    recurrence: parseEventRecurrence(event.recurrence_json),
    embed: parseEventEmbed(event.embed_json),
    buttons: parseEventButtons(event.buttons_json),
  });
  return eventAuditView({
    scheduledAt: event.scheduledAt,
    channelId: event.channelId,
    status: event.status,
    maxParticipants: event.maxParticipants,
    registrationEnabled: event.registrationEnabled,
    waitlistEnabled: event.waitlistEnabled,
    eventRoleId: event.eventRoleId,
    reminders: event.reminders,
    recurrence: event.recurrence,
    embed: event.embed,
    buttons: event.buttons,
  });
}

type SendResult = { id: string } | { status: number };
async function sendOrEdit(channelId: string, messageId: string | null, embed: EventEmbedPayload, buttons: RenderedEventButton[], eventId: string, files: readonly StoredAsset<EventImageTarget>[]): Promise<SendResult> {
  const components = buttons.length ? [{ type: 1, components: eventButtonPayloads(eventId, buttons) }] : [];
  const bodyData = { embeds: [embed], components, ...(messageId ? { attachments: [] } : {}), allowed_mentions: { parse: [] } };
  const { body, headers } = discordMessageBody(bodyData, files);
  try {
    const response = await discordFetch(`/channels/${channelId}/messages${messageId ? `/${messageId}` : ""}`, { method: messageId ? "PATCH" : "POST", headers, body });
    if (!response.ok) return { status: response.status };
    return await response.json() as { id: string };
  } catch (error) {
    logger.warn("[EVENTS] Не удалось отправить сообщение события", channelId, messageId ?? "new", error);
    return { status: 0 };
  }
}

type SyncResult = {
  messageId: string | null;
  warning: string | null;
  publishFailed?: boolean;
  patchFailed?: boolean;
  oldMessage?: { channelId: string; messageId: string };
};

async function syncDiscord(current: EventRow, channelId: string, embed: EventEmbedPayload, buttons: RenderedEventButton[], files: readonly StoredAsset<EventImageTarget>[]): Promise<SyncResult> {
  const active = current.status === "scheduled" || current.status === "live";
  if (!active) {
    return {
      messageId: null,
      warning: null,
      ...(current.message_id && current.channel_id !== channelId ? { oldMessage: { channelId: current.channel_id, messageId: current.message_id } } : {}),
    };
  }
  if (!current.message_id || current.channel_id !== channelId) {
    // Publish first: a failed send must not destroy the existing announcement.
    const sent = await sendOrEdit(channelId, null, embed, buttons, current.id, files);
    if (!("id" in sent)) return { messageId: null, warning: "Не удалось отправить сообщение события в канал.", ...(current.message_id ? { publishFailed: true } : {}) };
    return {
      messageId: sent.id,
      warning: null,
      ...(current.message_id ? { oldMessage: { channelId: current.channel_id, messageId: current.message_id } } : {}),
    };
  }
  const messageId = current.message_id;
  if (!messageId) return { messageId: null, warning: null };
  const patched = await sendOrEdit(channelId, messageId, embed, buttons, current.id, files);
  if ("id" in patched) return { messageId: patched.id, warning: null };
  if (patched.status !== 404) return { messageId, warning: "Не удалось обновить сообщение события — попробуйте ещё раз.", patchFailed: true };
  if (!active) return { messageId: null, warning: null };
  const resent = await sendOrEdit(channelId, null, embed, buttons, current.id, files);
  if ("id" in resent) return { messageId: resent.id, warning: null };
  return { messageId: null, warning: "Не удалось восстановить сообщение события." };
}

async function renderStoredEvent(guildId: string, lang: ReturnType<typeof guildLang>, event: EventRow) {
  const counts = eventCounts(event.id);
  const renderable = renderableOf(event);
  const embed = renderEventEmbed(lang, renderable, parseEventEmbed(event.embed_json), counts);
  const buttons = renderEventButtons(renderable, parseEventButtons(event.buttons_json), counts);
  const { assets } = await reattachEventImages(guildId, embed);
  return { embed, buttons, images: assets };
}

async function restoreEventMessage(guildId: string, lang: ReturnType<typeof guildLang>, current: EventRow): Promise<void> {
  if (!current.message_id) return;
  const { embed, buttons, images } = await renderStoredEvent(guildId, lang, current);
  const restored = await sendOrEdit(current.channel_id, current.message_id, embed, buttons, current.id, images);
  if (!("id" in restored)) throw new Error(`event message restore failed (${restored.status})`);
}

export async function listGuildEvents(guildId: string, limit: number, offset: number): Promise<EventListDto> {
  const { events, total } = listEventsPage(guildId, limit, offset);
  const ids = events.flatMap(view => view.participants.map(p => p.userId));
  const names = await guildMemberNamesFor(guildId, ids);
  return { total, events: events.map(view => ({ ...view, participants: view.participants.map(p => ({ ...p, name: names.get(p.userId) ?? null })) })) };
}

export async function saveGuildEvent(
  guildId: string,
  user: { id: string; name: string },
  form: FormData | null,
  data: Record<string, unknown>,
): Promise<{ ok: true; id: string; image: string; thumbnail: string; warning?: string }> {
  const lang = guildLang(guildId);
  const input = clampEventInput(data);
  if ("error" in input) throw new ApiError(400, input.error);
  await ensureResources(guildId, {
    channels: { ids: [input.channelId], types: CHANNEL_TYPES.text },
    ...(input.eventRoleId ? { roles: { ids: [input.eventRoleId], assignable: true } } : {}),
  });
  const id = typeof data.id === "string" && data.id.length ? data.id : null;
  const current = id ? getEventInGuild(guildId, id) : undefined;
  if (id && !current) throw new ApiError(404, "Событие не найдено.");
  if (!id && input.status !== "scheduled" && input.status !== "live") throw new ApiError(400, "Новое событие можно создать только запланированным или сразу начатым.");
  assertBotToken();

  const embed = input.embed;
  const setAsset = (target: EventImageTarget, url: string) => setEmbedAsset(embed, target, url);
  const fieldUrl = (target: EventImageTarget) => target === "thumbnail" ? embed.thumbnail?.url : embed.image?.url;
  let uploads: UploadAssetSet<EventImageTarget>;
  try {
    uploads = await collectFormAssets<EventImageTarget>({
      form,
      specs: [{ formKey: "thumbnailFile", target: "thumbnail" }, { formKey: "imageFile", target: "image" }],
      targets: ["thumbnail", "image"],
      urlOf: fieldUrl,
      prefix: eventUploadPrefix(guildId),
      dir: eventUploadsDir(guildId),
      setAsset,
    });
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    throw new ApiError(400, error.message);
  }
  const { assets, originals } = uploads;
  const persistAssets = async () => {
    try {
      await persistUploadedAssets(eventUploadsDir(guildId), eventUploadPrefix(guildId), assets, originals, setAsset);
    } catch (error) {
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      throw error;
    }
  };

  let saved: EventRow;
  let warning: string | null = null;
  const roleAssignments: { userId: string; roleId: string; add: boolean }[] = [];
  const counts = current ? eventCounts(current.id) : { joined: 0, waitlist: 0 };
  const renderable: RenderableEvent = { status: input.status, scheduledAt: input.scheduledAt, maxParticipants: input.maxParticipants, registrationEnabled: input.registrationEnabled, waitlistEnabled: input.waitlistEnabled };
  const rendered = renderEventEmbed(lang, renderable, embed, counts);
  const buttons = renderEventButtons(renderable, input.buttons, counts);
  const previousFilenames = current ? eventImageNames(current.embed_json, guildId) : [];
  if (current) {
    await persistAssets();
    const sync = await syncDiscord(current, input.channelId, rendered, buttons, assets);
    if (sync.publishFailed || sync.patchFailed) {
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      throw new ApiError(502, sync.patchFailed ? "Не удалось обновить сообщение события. Изменения не сохранены." : "Не удалось отправить сообщение события в новый канал. Изменения не сохранены.");
    }
    warning = sync.warning;
    const seriesId = current.series_id ?? current.id;
    const previousFollower = nextScheduledEvent(guildId, seriesId, current.id);
    const rollbackDiscord = async () => {
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      if (sync.messageId && sync.messageId !== current.message_id) {
        await discordFetch(`/channels/${input.channelId}/messages/${sync.messageId}`, { method: "DELETE" }).catch(() => null);
      } else {
        await restoreEventMessage(guildId, lang, current).catch(error => logger.warn("[EVENTS] Не удалось восстановить сообщение события", guildId, current.id, error));
      }
    };
    let updated: EventRow | null;
    try {
      updated = updateEvent(guildId, current.id, { ...input, messageId: sync.messageId });
      if (!updated) throw new ApiError(409, "Событие было удалено во время сохранения.");
    } catch (error) {
      await rollbackDiscord();
      throw error;
    }
    if (sync.oldMessage) {
      const deleted = await discordFetch(`/channels/${sync.oldMessage.channelId}/messages/${sync.oldMessage.messageId}`, { method: "DELETE" })
        .then(response => response.ok || response.status === 404, () => false);
      if (!deleted) warning = "Новое сообщение отправлено, но старое удалить не удалось.";
    }
    if (input.recurrence.freq === "none") {
      if (previousFollower?.message_id) {
        const deleted = await deleteDiscordMessage(previousFollower.channel_id, previousFollower.message_id);
        if (!deleted) warning ??= "Повторение отключено, но сообщение следующего события удалить не удалось.";
      }
    } else {
      const follower = nextScheduledEvent(guildId, seriesId, current.id);
      if (follower?.message_id) {
        try {
          const renderedFollower = await renderStoredEvent(guildId, lang, follower);
          if (previousFollower && previousFollower.channel_id !== follower.channel_id) {
            const sent = await sendOrEdit(follower.channel_id, null, renderedFollower.embed, renderedFollower.buttons, follower.id, renderedFollower.images);
            if (!("id" in sent)) throw new Error(`follower publish failed (${sent.status})`);
            if (previousFollower.message_id) await deleteDiscordMessage(previousFollower.channel_id, previousFollower.message_id);
            updateEventMessage(follower.id, sent.id);
          } else {
            const patched = await sendOrEdit(follower.channel_id, follower.message_id, renderedFollower.embed, renderedFollower.buttons, follower.id, renderedFollower.images);
            if (!("id" in patched)) throw new Error(`follower patch failed (${patched.status})`);
            if (patched.id !== follower.message_id) updateEventMessage(follower.id, patched.id);
          }
        } catch (error) {
          logger.warn("[EVENTS] Не удалось обновить сообщение следующего повторения", guildId, follower.id, error);
          warning ??= "Основное событие сохранено, но сообщение следующего повторения обновить не удалось.";
        }
      }
    }
    saved = updated;
    const active = input.status !== "completed" && input.status !== "cancelled";
    const participants = eventParticipants(current.id);
    if (current.event_role_id && (!active || input.eventRoleId !== current.event_role_id)) {
      for (const participant of participants) roleAssignments.push({ userId: participant.user_id, roleId: current.event_role_id, add: false });
    }
    if (active && input.eventRoleId && (input.eventRoleId !== current.event_role_id || current.status === "completed" || current.status === "cancelled")) {
      for (const participant of participants) if (!participant.waitlist) roleAssignments.push({ userId: participant.user_id, roleId: input.eventRoleId, add: true });
    }
  } else {
    const id = crypto.randomUUID();
    await persistAssets();
    const sent = await sendOrEdit(input.channelId, null, rendered, buttons, id, assets);
    if (!("id" in sent)) {
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      throw new ApiError(502, "Не удалось отправить сообщение в выбранный канал.");
    }
    try {
      saved = insertEvent(guildId, { ...input, id, messageId: sent.id });
    } catch (error) {
      await discordFetch(`/channels/${input.channelId}/messages/${sent.id}`, { method: "DELETE" }).catch(() => null);
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      throw error;
    }
  }
  after(() => cleanupUnusedEventImages(guildId));
  after(() => deleteUnusedEventImages(guildId, previousFilenames));
  if (roleAssignments.length) {
    after(async () => {
      await Promise.allSettled(roleAssignments.map(item => applyEventRole(guildId, item.userId, item.roleId, item.add)));
    });
  }
  const title = embed.title ?? "без названия";
  if (current) {
    recordDashboardDiff(guildId, user, AUDIT_SECTION.events, `Событие «${title}»: `,
      auditView(current),
      auditView(input),
      { "Повтор": "изменён", "Сообщение": "изменено", "Кнопки": "изменены" });
  } else {
    recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Создано событие «${title}»`);
  }
  return { ok: true, id: saved.id, image: embed.image?.url ?? "", thumbnail: embed.thumbnail?.url ?? "", ...(warning ? { warning } : {}) };
}


export async function deleteGuildEvent(
  guildId: string,
  user: { id: string; name: string },
  id: string,
  participant: string | null,
): Promise<{ ok: true; promotedUserId?: string | null; warning?: string }> {
  const lang = guildLang(guildId);
  const token = hasBotToken();
  if (participant) {
    if (!isSnowflake(participant)) throw new ApiError(400, "Некорректный ID участника.");
    const result = removeParticipant(id, participant, guildId);
    if (!result) throw new ApiError(404, "Событие или участник не найдены.");
    const event = getEventInGuild(guildId, id);
    if (event?.event_role_id) {
      if (result.wasJoined) await applyEventRole(guildId, participant, event.event_role_id, false);
      if (result.promotedUserId) await applyEventRole(guildId, result.promotedUserId, event.event_role_id, true);
    }
    let warning: string | null = null;
    if (token && event) {
      const { embed, buttons, images } = await renderStoredEvent(guildId, lang, event);
      const sync = await syncDiscord(event, event.channel_id, embed, buttons, images);
      if (sync.messageId && sync.messageId !== event.message_id) updateEventMessage(event.id, sync.messageId);
      warning = sync.warning;
    }
    recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Участник ${userRef(participant)} удалён из события${result.promotedUserId ? `, ${userRef(result.promotedUserId)} переведён из очереди` : ""}`);
    return { ok: true, promotedUserId: result.promotedUserId, ...(warning ? { warning } : {}) };
  }
  const beforeDelete = getEventInGuild(guildId, id);
  const roleUsers = beforeDelete?.event_role_id ? eventParticipants(id).map(participant => participant.user_id) : [];
  const previousFilenames = beforeDelete ? eventImageNames(beforeDelete.embed_json, guildId) : [];
  const removed = deleteEvent(guildId, id);
  if (!removed) throw new ApiError(404, "Событие не найдено.");
  if (beforeDelete?.event_role_id && roleUsers.length) {
    const roleId = beforeDelete.event_role_id;
    after(async () => { await Promise.allSettled(roleUsers.map(userId => applyEventRole(guildId, userId, roleId, false))); });
  }
  after(() => cleanupUnusedEventImages(guildId));
  after(() => deleteUnusedEventImages(guildId, previousFilenames));
  if (!token && removed.messageId) {
    recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Событие «${removed.embed.title ?? "без названия"}» удалено, DISCORD_TOKEN не настроен`);
    return { ok: true, warning: "Событие удалено, но бот не настроен и не смог удалить сообщение в Discord." };
  }
  if (token && removed.messageId && !(await deleteDiscordMessage(removed.channelId, removed.messageId))) {
    recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Событие «${removed.embed.title ?? "без названия"}» удалено, сообщение в Discord не удалено`);
    return { ok: true, warning: "Событие удалено, но сообщение в Discord удалить не удалось." };
  }
  recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Событие «${removed.embed.title ?? "без названия"}» удалено`);
  return { ok: true };
}
