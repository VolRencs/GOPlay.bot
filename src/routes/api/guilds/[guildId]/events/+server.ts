import { after } from "#lib/errors.ts";
import { logger } from "#lib/logger.ts";
import { guildMemberNamesFor, guildRoute, requireBotToken } from "#lib/guild-access.ts";
import { deleteDiscordMessage, discordFetch } from "#lib/discord-api.ts";
import { isSnowflake } from "#lib/ids.ts";
import { json, jsonError, stableJson } from "#lib/json.ts";
import { readFormDataJson } from "#lib/http.ts";
import { recordDashboardChange, recordDashboardDiff } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/labels.ts";
import { channelRef, formatTime, parsePagination, roleRef, userRef } from "#lib/format.ts";
import { eventStatusMeta } from "#lib/labels.ts";
import { guildLang } from "#lib/i18n/bot.ts";
import { eventUploadPrefix, eventUploadsDir, rejectOversized } from "#lib/uploads.ts";
import { AssetError, cleanupUnusedEventImages, collectFormAssets, deleteUnusedEventImages, discordMessageBody, eventImageNames, persistUploadedAssets, reattachStoredAssets, removeUploadedAssets, setEmbedAsset, type StoredAsset, type UploadAssetSet } from "#lib/assets.ts";
import { applyEventRole, clampEventInput, deleteEvent, eventCounts, eventParticipants, getEventInGuild, insertEvent, listEventsPage, removeParticipant, updateEvent, updateEventMessage } from "#lib/events/store.ts";
import { eventButtonPayloads, parseEventButtons, parseEventEmbed, parseEventRecurrence, parseEventReminders, renderEventButtons, renderEventEmbed, renderableOf } from "#lib/events/embed.ts";
import type { EventEmbedPayload, EventRow, RenderableEvent, RenderedEventButton } from "#lib/events/types.ts";
import type { EventInputDto, EventListDto } from "#contracts/events.ts";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";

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
  const bodyData = { embeds: [embed], components, allowed_mentions: { parse: [] } };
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
  if ((!current.message_id || current.channel_id !== channelId) && active) {
    // Publish first: a failed send must not destroy the existing announcement.
    const sent = await sendOrEdit(channelId, null, embed, buttons, current.id, files);
    if (!("id" in sent)) return { messageId: null, warning: "Не удалось отправить сообщение события в канал.", ...(current.message_id ? { publishFailed: true } : {}) };
    return {
      messageId: sent.id,
      warning: null,
      ...(current.message_id ? { oldMessage: { channelId: current.channel_id, messageId: current.message_id } } : {}),
    };
  }
  const messageId = active ? current.message_id : current.message_id && current.channel_id === channelId ? current.message_id : null;
  if (!messageId) return { messageId: null, warning: null };
  const patched = await sendOrEdit(channelId, messageId, embed, buttons, current.id, files);
  if ("id" in patched) return { messageId: patched.id, warning: null };
  if (patched.status !== 404) return { messageId, warning: "Не удалось обновить сообщение события — попробуйте ещё раз.", patchFailed: true };
  if (!active) return { messageId: null, warning: null };
  const resent = await sendOrEdit(channelId, null, embed, buttons, current.id, files);
  if ("id" in resent) return { messageId: resent.id, warning: null };
  return { messageId: null, warning: "Не удалось восстановить сообщение события." };
}

async function restoreEventMessage(guildId: string, lang: ReturnType<typeof guildLang>, current: EventRow): Promise<void> {
  if (!current.message_id) return;
  const counts = eventCounts(current.id);
  const renderable = renderableOf(current);
  const embed = renderEventEmbed(lang, renderable, parseEventEmbed(current.embed_json), counts);
  const buttons = renderEventButtons(renderable, parseEventButtons(current.buttons_json), counts);
  const stored = await reattachStoredAssets<EventImageTarget>({
    targets: ["thumbnail", "image"],
    urlOf: target => target === "thumbnail" ? embed.thumbnail?.url : embed.image?.url,
    skipTargets: [],
    prefix: eventUploadPrefix(guildId),
    dir: eventUploadsDir(guildId),
    setAsset: (target, url) => setEmbedAsset(embed, target, url),
    optional: true,
  });
  const restored = await sendOrEdit(current.channel_id, current.message_id, embed, buttons, current.id, stored.assets);
  if (!("id" in restored)) throw new Error(`event message restore failed (${restored.status})`);
}

export const GET = guildRoute(async (request, { guildId }) => {
  const url = new URL(request.url);
  const { limit, offset } = parsePagination(url.searchParams, { defaultLimit: 50 });
  const { events, total } = listEventsPage(guildId, limit, offset);
  const ids = events.flatMap(view => view.participants.map(p => p.userId));
  const names = await guildMemberNamesFor(guildId, ids);
  return json<EventListDto>({ total, events: events.map(view => ({ ...view, participants: view.participants.map(p => ({ ...p, name: names.get(p.userId) ?? null })) })) });
});

export const POST = guildRoute(async (request, { guildId, user }) => {
  const lang = guildLang(guildId);
  const oversized = rejectOversized(request);
  if (oversized) return oversized;
  const parsedBody = await readFormDataJson<Record<string, unknown>>(request);
  if (!parsedBody) return jsonError("Не удалось прочитать данные события.");
  const { form, data } = parsedBody;
  const input = clampEventInput(data);
  if ("error" in input) return jsonError(input.error);
  const resourcesCheck = await validateResources(guildId, {
    channels: { ids: [input.channelId], types: CHANNEL_TYPES.text },
    ...(input.eventRoleId ? { roles: { ids: [input.eventRoleId], assignable: true } } : {}),
  });
  if (!resourcesCheck.ok) return resourceError(resourcesCheck);
  const id = typeof data.id === "string" && data.id.length ? data.id : null;
  const current = id ? getEventInGuild(guildId, id) : undefined;
  if (id && !current) return jsonError("Событие не найдено.", 404);
  if (!id && input.status !== "scheduled" && input.status !== "live") return jsonError("Новое событие можно создать только запланированным или сразу начатым.");
  const tokenError = requireBotToken();
  if (tokenError) return tokenError;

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
    return jsonError(error.message);
  }
  const { assets, originals } = uploads;
  const persistAssets = async () => persistUploadedAssets(eventUploadsDir(guildId), eventUploadPrefix(guildId), assets, originals, setAsset);

  let saved: EventRow;
  let warning: string | null = null;
  const roleAssignments: { userId: string; roleId: string; add: boolean }[] = [];
  const counts = current ? eventCounts(current.id) : { joined: 0, waitlist: 0 };
  const renderable: RenderableEvent = { status: input.status, scheduledAt: input.scheduledAt, maxParticipants: input.maxParticipants, registrationEnabled: input.registrationEnabled, waitlistEnabled: input.waitlistEnabled };
  const rendered = renderEventEmbed(lang, renderable, embed, counts);
  const buttons = renderEventButtons(renderable, input.buttons, counts);
  const previousFilenames = current ? eventImageNames(current.embed_json, guildId) : [];
  if (current) {
    try {
      await persistAssets();
    } catch (error) {
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      throw error;
    }
    const sync = await syncDiscord(current, input.channelId, rendered, buttons, assets);
    if (sync.publishFailed || sync.patchFailed) {
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      return jsonError(sync.patchFailed ? "Не удалось обновить сообщение события. Изменения не сохранены." : "Не удалось отправить сообщение события в новый канал. Изменения не сохранены.", 502);
    }
    warning = sync.warning;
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
      if (!updated) {
        await rollbackDiscord();
        return jsonError("Событие было удалено во время сохранения.", 409);
      }
    } catch (error) {
      await rollbackDiscord();
      throw error;
    }
    if (sync.oldMessage) {
      const deleted = await discordFetch(`/channels/${sync.oldMessage.channelId}/messages/${sync.oldMessage.messageId}`, { method: "DELETE" })
        .then(response => response.ok || response.status === 404, () => false);
      if (!deleted) warning = "Новое сообщение отправлено, но старое удалить не удалось.";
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
    try {
      await persistAssets();
    } catch (error) {
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      throw error;
    }
    const sent = await sendOrEdit(input.channelId, null, rendered, buttons, id, assets);
    if (!("id" in sent)) {
      await removeUploadedAssets(eventUploadsDir(guildId), assets, originals);
      return jsonError("Не удалось отправить сообщение в выбранный канал.", 502);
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
  return json({ ok: true, id: saved.id, image: embed.image?.url ?? "", thumbnail: embed.thumbnail?.url ?? "", ...(warning ? { warning } : {}) });
});

export const DELETE = guildRoute(async (request, { guildId, user }) => {
  const lang = guildLang(guildId);
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  const participant = url.searchParams.get("participant");
  const token = process.env.DISCORD_TOKEN;
  if (participant) {
    if (!isSnowflake(participant)) return jsonError("Некорректный ID участника.");
    const result = removeParticipant(id, participant, guildId);
    if (!result) return jsonError("Событие или участник не найдены.", 404);
    const event = getEventInGuild(guildId, id);
    if (event?.event_role_id) {
      if (result.wasJoined) await applyEventRole(guildId, participant, event.event_role_id, false);
      if (result.promotedUserId) await applyEventRole(guildId, result.promotedUserId, event.event_role_id, true);
    }
    let warning: string | null = null;
    if (token && event) {
      const counts = eventCounts(event.id);
      const renderable = renderableOf(event);
      const embed = renderEventEmbed(lang, renderable, parseEventEmbed(event.embed_json), counts);
      const buttons = renderEventButtons(renderable, parseEventButtons(event.buttons_json), counts);
      const images = await reattachStoredAssets<EventImageTarget>({
        targets: ["thumbnail", "image"],
        urlOf: target => target === "thumbnail" ? embed.thumbnail?.url : embed.image?.url,
        skipTargets: [],
        prefix: eventUploadPrefix(guildId),
        dir: eventUploadsDir(guildId),
        setAsset: (target, url) => setEmbedAsset(embed, target, url),
        optional: true,
      });
      const sync = await syncDiscord(event, event.channel_id, embed, buttons, images.assets);
      if (sync.messageId && sync.messageId !== event.message_id) updateEventMessage(event.id, sync.messageId);
      warning = sync.warning;
    }
    recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Участник ${userRef(participant)} удалён из события${result.promotedUserId ? `, ${userRef(result.promotedUserId)} переведён из очереди` : ""}`);
    return json({ ok: true, promotedUserId: result.promotedUserId, ...(warning ? { warning } : {}) });
  }
  const beforeDelete = getEventInGuild(guildId, id);
  const roleUsers = beforeDelete?.event_role_id ? eventParticipants(id).map(participant => participant.user_id) : [];
  const previousFilenames = beforeDelete ? eventImageNames(beforeDelete.embed_json, guildId) : [];
  const removed = deleteEvent(guildId, id);
  if (!removed) return jsonError("Событие не найдено.", 404);
  if (beforeDelete?.event_role_id && roleUsers.length) {
    const roleId = beforeDelete.event_role_id;
    after(async () => { await Promise.allSettled(roleUsers.map(userId => applyEventRole(guildId, userId, roleId, false))); });
  }
  after(() => cleanupUnusedEventImages(guildId));
  if (!token && removed.messageId) {
    recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Событие «${removed.embed.title ?? "без названия"}» удалено, DISCORD_TOKEN не настроен`);
    return json({ ok: true, warning: "Событие удалено, но бот не настроен и не смог удалить сообщение в Discord." });
  }
  if (token && removed.messageId && !(await deleteDiscordMessage(removed.channelId, removed.messageId))) {
    recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Событие «${removed.embed.title ?? "без названия"}» удалено, сообщение в Discord не удалено`);
    return json({ ok: true, warning: "Событие удалено, но сообщение в Discord удалить не удалось." });
  }
  after(() => deleteUnusedEventImages(guildId, previousFilenames));
  recordDashboardChange(guildId, user, AUDIT_SECTION.events, `Событие «${removed.embed.title ?? "без названия"}» удалено`);
  return json({ ok: true });
});
