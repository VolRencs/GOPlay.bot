import { stmt } from "../../db/statements.ts";
import { count } from "../../lib/perf.ts";
import { logger } from "../../lib/logger.ts";
import { isMissingDiscordResource } from "../../lib/errors.ts";
import { guildLang } from "../../lib/i18n/bot.ts";
import { getSessionTextChannelId, playbackStateOf } from "../../lib/player/index.ts";
import { resolveChannel } from "../logging/index.ts";
import { renderMusicPanel } from "./panel.ts";

const PANEL_DEBOUNCE_MS = 500;

type PanelRef = { channelId: string; messageId: string };
export const panels = new Map<string, PanelRef>();
const panelTimers = new Map<string, ReturnType<typeof setTimeout>>();
const panelBusy = new Set<string>();
const panelPending = new Set<string>();
let stopped = false;

function rememberPanel(guildId: string, channelId: string, messageId: string): void {
  try { stmt.musicSessionUpsert.run({ guild_id: guildId, channel_id: channelId, message_id: messageId }); }
  catch (error) { logger.warn("[MUSIC] Не удалось сохранить панель для очистки после рестарта", guildId, error); }
}

export function forgetPanel(guildId: string): void {
  panels.delete(guildId);
  try { stmt.musicSessionDelete.run(guildId); } catch { }
}

export function refreshPanel(guildId: string): void {
  if (stopped) return;
  if (panelBusy.has(guildId)) { panelPending.add(guildId); return; }
  if (panelTimers.has(guildId)) return;
  panelTimers.set(guildId, setTimeout(() => {
    panelTimers.delete(guildId);
    void runPanelRefresh(guildId);
  }, PANEL_DEBOUNCE_MS).unref());
}

async function runPanelRefresh(guildId: string): Promise<void> {
  panelBusy.add(guildId);
  try { await refreshPanelNow(guildId); } catch {  }
  finally {
    panelBusy.delete(guildId);
    if (panelPending.has(guildId)) { panelPending.delete(guildId); refreshPanel(guildId); }
  }
}

export function stopPanelManager(): void {
  stopped = true;
  for (const timer of panelTimers.values()) clearTimeout(timer);
  panelTimers.clear();
  panelBusy.clear();
  panelPending.clear();
}

export async function deletePanelMessage(ref: PanelRef): Promise<void> {
  const channel = await resolveChannel(ref.channelId);
  if (!channel) return;
  await channel.messages.delete(ref.messageId).catch(() => null);
}

function schedulePanelRetry(guildId: string, delayMs = 30_000): void {
  if (stopped || panelTimers.has(guildId)) return;
  panelTimers.set(guildId, setTimeout(() => {
    panelTimers.delete(guildId);
    refreshPanel(guildId);
  }, delayMs).unref());
}

async function refreshPanelNow(guildId: string): Promise<void> {
  const ref = panels.get(guildId);
  const state = playbackStateOf(guildId);
  if (!state) {
    if (ref) void deletePanelMessage(ref);
    forgetPanel(guildId);
    return;
  }
  const channelId = ref?.channelId ?? getSessionTextChannelId(guildId);
  if (!channelId) return;
  let channel;
  try { channel = await resolveChannel(channelId, true); }
  catch (error) {
    logger.warn("[MUSIC] Канал панели временно недоступен, повторю позже", guildId, error);
    schedulePanelRetry(guildId);
    return;
  }
  if (!channel) { forgetPanel(guildId); return; }
  const payload = renderMusicPanel(state, guildLang(guildId));
  if (ref) {
    try {
      count("music.panel_edit");
      await channel.messages.edit(ref.messageId, payload);
      return;
    } catch (error) {
      if (!isMissingDiscordResource(error)) {
        logger.warn("[MUSIC] Панель не обновлена", guildId, error);
        return;
      }
      forgetPanel(guildId);
    }
  }
  try {
    const message = await channel.send(payload);
    panels.set(guildId, { channelId: channel.id, messageId: message.id });
    rememberPanel(guildId, channel.id, message.id);
  } catch (error) {
    logger.warn("[MUSIC] Панель не отправлена", guildId, error);
    schedulePanelRetry(guildId);
  }
}
