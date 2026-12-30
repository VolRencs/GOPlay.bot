import { Events, type Client } from "discord.js";
import { logger } from "../../lib/logger.ts";
import { stmt } from "../../db/statements.ts";
import { resolveChannel } from "../logging/index.ts";
import { musicSettingsFor } from "../../settings/index.ts";
import { canConnectAndSpeak } from "./shared.ts";
import { on, onInteraction, onOnce, runtime } from "../runtime/registry.ts";
import { panels, refreshPanel, stopPanelManager } from "./panel-manager.ts";
import { handleMusicSelect, handlePanelButton, startMusicInteractionTimers } from "./interactions.ts";
import { pickFollowTarget } from "../../lib/player/types.ts";
import { recordAchievementMetric } from "../../lib/achievements/service.ts";
import {
  configurePlayerHooks, getSessionTextChannelId, moveToVoice, playbackStateOf, refreshSessionActivity,
} from "../../lib/player/session.ts";

export { handleMusicCommand, handleStopCommand } from "./command.ts";
export function stopMusic(): void {
  stopPanelManager();
}
const PANEL_PROGRESS_MS = 20_000;

let registered = false;
export function registerMusic(client: Client): void {
  if (registered) return;
  registered = true;
  runtime.timer("music:progress", PANEL_PROGRESS_MS, "MUSIC:PROGRESS", () => {
    for (const guildId of panels.keys()) {
      if (playbackStateOf(guildId)) refreshPanel(guildId);
    }
  });
  startMusicInteractionTimers();
  configurePlayerHooks({
    onMusicChange: refreshPanel,
    humansInBotChannel: guildId => {
      const guild = client.guilds.cache.get(guildId);
      const channelId = guild?.members.me?.voice.channelId;
      const channel = channelId ? guild!.channels.cache.get(channelId) : null;
      return channel?.isVoiceBased() ? channel.members.filter(m => !m.user.bot).size : 0;
    },
    onTrackStart: (guildId, requestedBy) => {
      try {
        if (requestedBy && requestedBy !== client.user?.id) recordAchievementMetric(guildId, requestedBy, "music_tracks", 1);
      } catch (error) {
        logger.warn("[ACHIEVEMENTS] Не удалось учесть трек", guildId, requestedBy, error);
      }
      const guild = client.guilds.cache.get(guildId);
      if (!guild) return;
      const requesterVc = guild.members.cache.get(requestedBy)?.voice.channelId ?? null;
      const target = pickFollowTarget(guild.members.me?.voice.channelId ?? null, requesterVc, musicSettingsFor(guildId).voice_channel_ids);
      if (!target) return;
      const channel = guild.channels.cache.get(target);
      const perms = channel?.isVoiceBased() ? canConnectAndSpeak(channel, guild.members.me) : null;
      if (!perms?.connect || !perms?.speak) {
        logger.info("[MUSIC] Не переехал к автору: канал недоступен или нет прав", guildId, target);
        return;
      }
      moveToVoice(guildId, target);
    },
  });
  on(client, Events.VoiceStateUpdate, "MUSIC_VOICE", (oldState, newState) => {
    if (oldState.id === client.user!.id) {
      if (oldState.channelId !== newState.channelId) refreshSessionActivity(newState.guild.id);
      return;
    }
    const guildId = newState.guild.id;
    if (!getSessionTextChannelId(guildId)) return;
    if (oldState.channelId === newState.channelId) return;
    refreshSessionActivity(guildId);
  });
  onInteraction("MUSIC_PANEL", i => {
    if (i.isButton() && i.customId.startsWith("music:")) return handlePanelButton(i);
    return undefined;
  });
  onInteraction("MUSIC_SELECT", i => {
    if (i.isStringSelectMenu() && i.customId.startsWith("music:")) return handleMusicSelect(i);
    return undefined;
  });
  onOnce(client, Events.ClientReady, "MUSIC_STARTUP", async () => {
    const rows = stmt.musicSessionAll.all();
    let panelsRemoved = 0, voiceLeft = 0;
    for (const row of rows) {
      const guild = client.guilds.cache.get(row.guild_id);
      if (!guild) { stmt.musicSessionDelete.run(row.guild_id); continue; }
      let channel;
      try { channel = await resolveChannel(row.channel_id, true); }
      catch (error) { logger.warn("[MUSIC] Канал старой панели пока недоступен, оставляю запись", row.guild_id, error); continue; }
      if (channel) {
        await channel.messages.delete(row.message_id).catch(() => null);
        panelsRemoved++;
      }
      if (guild.members.me?.voice.channelId) {
        await guild.members.me.voice.disconnect().catch(() => null);
        voiceLeft++;
      }
      stmt.musicSessionDelete.run(row.guild_id);
    }
    if (rows.length) logger.info("[MUSIC] После перезапуска убрано панелей:", panelsRemoved, "· выходов из голосовых каналов:", voiceLeft);
  });
}
