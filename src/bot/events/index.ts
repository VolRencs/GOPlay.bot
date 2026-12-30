import { Events, MessageFlags, type Client, type Interaction } from "discord.js";
import { applyEventRole, claimReminder, detachEventMessage, dueReminders, eventCounts, eventParticipants, eventsByChannel, eventsMissingMessage, eventsWithMessage, getEvent, getEventInGuild, guildNameFor, joinEvent, leaveEvent, reminderContent, removeParticipantFromGuild, sendReminderDm, transitionDueEvents, updateEventMessage } from "../../lib/events/store.ts";
import { eventButtonPayloads, parseEventButtons, parseEventEmbed, renderEventButtons, renderEventEmbed, renderableOf } from "../../lib/events/store.ts";
import type { EventEmbedPayload, EventRow } from "../../contracts/events.ts";
import { resolveChannel } from "../logging/index.ts";
import { logger } from "../../lib/logger.ts";
import { failInteraction, isMissingDiscordResource } from "../../lib/errors.ts";
import { count } from "../../lib/perf.ts";
import { reattachEventImages } from "../../lib/assets.ts";
import { createKeyedLock } from "../../lib/cache.ts";
import { on, onInteraction, onOnce, runtime } from "../runtime/registry.ts";
import { eventsTr, guildLang, guildTr } from "../../lib/i18n.ts";

let registered = false;
const withEventRoleLock = createKeyedLock();
const publishRetryAt = new Map<string, number>();

async function attachLocalImages(guildId: string, embed: EventEmbedPayload) {
  const { assets } = await reattachEventImages(guildId, embed);
  return assets.map(asset => ({ attachment: asset.bytes, name: asset.filename }));
}

export function registerEvents(client: Client) {
  if (registered) return;
  registered = true;
  stopping = false;
  onInteraction("EVENTS", handleInteraction);
  on(client, Events.GuildMemberRemove, "EVENTS:GONE", member => {
    for (const result of removeParticipantFromGuild(member.guild.id, member.user.id)) {
      const event = getEvent(result.eventId);
      if (event?.event_role_id && result.promotedUserId) {
        void withEventRoleLock(`${member.guild.id}:${result.promotedUserId}`, () => applyEventRole(member.guild.id, result.promotedUserId!, event.event_role_id, true));
      }
      void refreshMessage(member.guild.id, result.eventId);
    }
  });
  on(client, Events.ChannelDelete, "EVENTS:CHANNEL_GONE", channel => {
    if (!("guild" in channel)) return;
    const removals: Promise<void>[] = [];
    for (const event of eventsByChannel(channel.guild.id, channel.id)) {
      if (!event.event_role_id) continue;
      for (const participant of eventParticipants(event.id)) {
        removals.push(applyEventRole(channel.guild.id, participant.user_id, event.event_role_id, false));
      }
    }
    if (removals.length) void Promise.allSettled(removals);
  });
  onOnce(client, Events.ClientReady, "EVENTS:RECOVER", () => startRecovery(client));
  runtime.timer("events:tick", 30_000, "EVENTS:TICK", () => startTick(client));
}

let recovering = false;
let activeTick: Promise<void> | null = null;
let activeRecovery: Promise<void> | null = null;

function startRecovery(client: Client): Promise<void> {
  const task = recoverMessages(client).finally(() => { if (activeRecovery === task) activeRecovery = null; });
  activeRecovery = task;
  return task;
}

function startTick(client: Client): Promise<void> {
  if (activeTick) return activeTick;
  const task = tick(client).finally(() => { if (activeTick === task) activeTick = null; });
  activeTick = task;
  return task;
}

async function recoverMessages(client: Client): Promise<void> {
  recovering = true;
  try {
    const guildIds = [...client.guilds.cache.keys()];
    await publishMissingEvents(client, new Set(), Date.now(), false);
    for (const event of eventsWithMessage(guildIds)) {
      let channel;
      try { channel = await resolveChannel(event.channel_id, true); }
      catch { continue; }
      if (!channel) { detachEventMessage(event.message_id); continue; }
      try { await channel.messages.fetch(event.message_id); }
      catch (error) {
        if (isMissingDiscordResource(error, "message")) detachEventMessage(event.message_id);
      }
    }
  } finally { recovering = false; }
}

let stopping = false;

export async function stopEvents(): Promise<void> {
  stopping = true;
  runtime.clearTimer("events:tick");
  for (const timer of refreshRetries.values()) clearTimeout(timer);
  refreshRetries.clear();
  await Promise.allSettled([activeTick, activeRecovery].filter((task): task is Promise<void> => task !== null));
  await Promise.allSettled([...queues.values()]);
  queues.clear();
  queueGuilds.clear();
  pendingRefresh.clear();
  for (const guildId of guildGenerations.keys()) guildGenerations.set(guildId, generationOf(guildId) + 1);
}

export function stopGuildEvents(guildId: string): void {
  guildGenerations.set(guildId, generationOf(guildId) + 1);
  const prefix = `${guildId}:`;
  for (const [key, timer] of refreshRetries) {
    if (!key.startsWith(prefix)) continue;
    clearTimeout(timer);
    refreshRetries.delete(key);
  }
  for (const [eventId, ownerGuild] of queueGuilds) {
    if (ownerGuild === guildId) pendingRefresh.delete(eventId);
  }
}

async function handleInteraction(i: Interaction): Promise<void> {
  if (!i.isButton() || !i.customId.startsWith("event:")) return;
  const [, key, eventId] = i.customId.split(":");
  if ((key !== "join" && key !== "leave") || !eventId) return;
  const tr = guildTr(eventsTr, i.guildId ?? "");
  try {
    count(`events.${key}`);
    const event = getEventInGuild(i.guildId ?? "", eventId);
    if (!event) { await i.reply({ content: tr("notFound"), flags: MessageFlags.Ephemeral }).catch(() => null); return; }
    if (key === "join") {
      const result = joinEvent(eventId, i.user.id, event.guild_id);
      if (!result.ok) { await i.reply({ content: `❌ ${result.error}`, flags: MessageFlags.Ephemeral }).catch(() => null); return; }
      await i.reply({ content: result.action === "waitlisted" ? tr("waitlisted") : result.action === "already_joined" ? tr("alreadyJoined") : tr("joined"), flags: MessageFlags.Ephemeral }).catch(() => null);
      if (result.action === "joined") await withEventRoleLock(`${event.guild_id}:${i.user.id}`, () => applyEventRole(event.guild_id, i.user.id, event.event_role_id, true));
    } else {
      const result = leaveEvent(eventId, i.user.id, event.guild_id);
      if (!result.ok) { await i.reply({ content: `❌ ${result.error}`, flags: MessageFlags.Ephemeral }).catch(() => null); return; }
      await i.reply({ content: result.action === "not_registered" ? tr("notRegistered") : result.action === "left_waitlist" ? tr("leftWaitlist") : result.promotedUserId ? tr("leftPromoted") : tr("left"), flags: MessageFlags.Ephemeral }).catch(() => null);
      if (result.action === "left" || result.action === "promoted") {
        await withEventRoleLock(`${event.guild_id}:${i.user.id}`, () => applyEventRole(event.guild_id, i.user.id, event.event_role_id, false));
      }
      if (result.promotedUserId) await withEventRoleLock(`${event.guild_id}:${result.promotedUserId}`, () => applyEventRole(event.guild_id, result.promotedUserId!, event.event_role_id, true));
    }
    void refreshMessage(event.guild_id, event.id);
  } catch (error) {
    failInteraction("[EVENTS] Не удалось обработать кнопку события", i, error, tr("genericError"), i.guildId ?? "dm");
  }
}

const queues = new Map<string, Promise<void>>();
const queueGuilds = new Map<string, string>();
const pendingRefresh = new Set<string>();
const refreshRetries = new Map<string, ReturnType<typeof setTimeout>>();
const guildGenerations = new Map<string, number>();
const generationOf = (guildId: string): number => guildGenerations.get(guildId) ?? 0;
function clearRefreshRetry(guildId: string, eventId: string): void {
  const key = `${guildId}:${eventId}`;
  const timer = refreshRetries.get(key);
  if (timer) { clearTimeout(timer); refreshRetries.delete(key); }
}
function scheduleRefreshRetry(guildId: string, eventId: string, generation = generationOf(guildId)): void {
  if (stopping || generation !== generationOf(guildId)) return;
  const key = `${guildId}:${eventId}`;
  if (refreshRetries.has(key)) return;
  refreshRetries.set(key, setTimeout(() => {
    refreshRetries.delete(key);
    if (!stopping && generation === generationOf(guildId)) void refreshMessage(guildId, eventId);
  }, 60_000).unref());
}
function refreshMessage(guildId: string, eventId: string): Promise<void> {
  if (stopping) return Promise.resolve();
  const generation = generationOf(guildId);
  const running = queues.get(eventId);
  if (running) { pendingRefresh.add(eventId); return running; }
  const run = refreshMessageNow(guildId, eventId).catch((error: unknown) => {
    logger.warn("[EVENTS] Не удалось обновить сообщение события", guildId, eventId, error);
    scheduleRefreshRetry(guildId, eventId, generation);
  }).finally(() => {
    if (queues.get(eventId) === run) {
      queues.delete(eventId);
      queueGuilds.delete(eventId);
    }
    if (pendingRefresh.delete(eventId) && !stopping && generation === generationOf(guildId)) void refreshMessage(guildId, eventId);
  });
  queues.set(eventId, run);
  queueGuilds.set(eventId, guildId);
  return run;
}

async function buildEventMessage(event: EventRow): Promise<{ embed: EventEmbedPayload; components: { type: 1; components: ReturnType<typeof eventButtonPayloads> }[]; files: { attachment: Buffer; name: string }[] }> {
  const counts = eventCounts(event.id);
  const renderable = renderableOf(event);
  const embed = renderEventEmbed(guildLang(event.guild_id), renderable, parseEventEmbed(event.embed_json), counts);
  const files = await attachLocalImages(event.guild_id, embed);
  const buttons = renderEventButtons(renderable, parseEventButtons(event.buttons_json), counts);
  const components = buttons.length ? [{ type: 1 as const, components: eventButtonPayloads(event.id, buttons) }] : [];
  return { embed, components, files };
}

async function refreshMessageNow(guildId: string, eventId: string) {
  clearRefreshRetry(guildId, eventId);
  const event = getEventInGuild(guildId, eventId);
  if (!event) return;
  if (!event.message_id) {
    if (event.status === "scheduled" || event.status === "live") await publishEventMessage(event);
    return;
  }
  const channel = await resolveChannel(event.channel_id, true);
  if (!channel) { detachEventMessage(event.message_id); return; }
  const { embed, components, files } = await buildEventMessage(event);
  try {
    await channel.messages.edit(event.message_id, { embeds: [embed], components, files, attachments: [], allowedMentions: { parse: [] } });
  } catch (error) {
    if (isMissingDiscordResource(error)) detachEventMessage(event.message_id);
    else throw error;
  }
}

const REMINDER_CONCURRENCY = 5;
async function sendReminders(event: EventRow): Promise<void> {
  const participants = eventParticipants(event.id).filter(participant => !participant.waitlist);
  const guildName = guildNameFor(event.guild_id);
  const content = reminderContent(event, guildName);
  for (let i = 0; i < participants.length; i += REMINDER_CONCURRENCY) {
    const results = await Promise.allSettled(participants.slice(i, i + REMINDER_CONCURRENCY).map(p => sendReminderDm(p.user_id, event, guildName, content)));
    if (results.some(result => result.status === "rejected" || result.value === "retry")) {
      throw new Error("Не удалось доставить напоминание части участников");
    }
  }
}

async function publishMissingEvents(client: Client, createdIds: Set<string>, now: number, backoff: boolean): Promise<void> {
  const missing = eventsMissingMessage([...client.guilds.cache.keys()]);
  const missingIds = new Set(missing.map(event => event.id));
  for (const id of publishRetryAt.keys()) if (!missingIds.has(id)) publishRetryAt.delete(id);
  for (const event of missing) {
    if (createdIds.has(event.id) || !client.guilds.cache.has(event.guild_id)) continue;
    if (backoff && (publishRetryAt.get(event.id) ?? 0) > now) continue;
    if (backoff) publishRetryAt.set(event.id, now + 60_000);
    await publishEventMessage(event);
    if (getEvent(event.id)?.message_id) publishRetryAt.delete(event.id);
  }
}

let ticking = false;
async function tick(client: Client) {
  if (stopping || ticking || recovering) return;
  ticking = true;
  try {
    const now = Date.now();
    const inGuild = (guildId: string) => client.guilds.cache.has(guildId);
    // Move overdue events to live first: their reminders are no longer "upcoming".
    const { changed, created } = transitionDueEvents(now, inGuild);
    for (const reminder of dueReminders(now)) {
      const event = getEvent(reminder.event_id);
      if (!event) { claimReminder(reminder.id, now); continue; }
      // Do not consume reminders while the guild is unavailable: they should be retried after reconnect.
      if (!inGuild(event.guild_id)) continue;
      if (event.status !== "scheduled" || event.scheduled_at <= now) { claimReminder(reminder.id, now); continue; }
      try {
        await sendReminders(event);
      } catch (error) {
        logger.warn("[EVENTS] Не удалось отправить напоминание, повторю позже", event.id, error);
        continue;
      }
      claimReminder(reminder.id, Date.now());
    }
    const createdIds = new Set(created.map(event => event.id));
    for (const follower of created) await publishEventMessage(follower);
    await publishMissingEvents(client, createdIds, now, true);
    for (const event of changed) void refreshMessage(event.guild_id, event.id);
  } catch (error) {
    logger.error("[EVENTS] Ошибка в цикле событий:", error);
  } finally {
    ticking = false;
  }
}

async function publishEventMessage(event: EventRow) {
  try {
    const channel = await resolveChannel(event.channel_id);
    if (!channel) { logger.warn("[EVENTS] Канал недоступен, сообщение события не опубликовано:", event.channel_id); return; }
    const { embed, components, files } = await buildEventMessage(event);
    const message = await channel.send({ embeds: [embed], components, files, allowedMentions: { parse: [] } });
    try {
      updateEventMessage(event.id, message.id);
    } catch (error) {
      await message.delete().catch(() => null);
      throw error;
    }
  } catch (error) {
    logger.warn("[EVENTS] Не удалось опубликовать сообщение события:", event.id, error);
  }
}
