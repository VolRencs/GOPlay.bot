import { stmt } from "../db/statements.ts";
import { createVersionedCache } from "../lib/settings-cache.ts";
import { invalidateGuildLang } from "../lib/i18n/bot.ts";
import { invalidateAutoroleSettings } from "../lib/autorole.ts";
import { invalidateMusicSettings } from "../lib/music-settings.ts";
import { invalidateLevelSettings } from "../lib/levels-store.ts";
import { invalidateWelcomeSettings } from "./welcome.ts";
import { invalidateLoggingSettings } from "./logging/index.ts";
import { invalidateTempChannels } from "./tempchannels/index.ts";
import { invalidateAutomodSnapshot } from "./automod/index.ts";

const guildOfPanelKey = (key: string) => key.slice(0, key.indexOf(":"));

type ReactionPanel = { id: number; role_mode: string; options: { role_id: string; emoji: string | null }[] };
const reactionPanelCache = createVersionedCache<string, Map<string, ReactionPanel>>({
  guildOf: guildId => guildId,
  load: (guildId) => {
    const panels = new Map<string, ReactionPanel>();
    for (const row of stmt.panelReactions.all(guildId)) {
      if (!row.message_id) continue;
      const panel = panels.getOrInsertComputed(row.message_id, () => ({ id: row.id, role_mode: row.role_mode, options: [] }));
      if (row.role_id !== null) panel.options.push({ role_id: row.role_id, emoji: row.emoji });
    }
    return panels;
  },
});

type CachedPanel = {
  role_limit: number;
  role_mode: string;
  notify_enabled: number;
  notify_template: string;
  options: { role_id: string; emoji: string | null }[];
};

const panelInfoCache = createVersionedCache<string, CachedPanel | null>({
  guildOf: guildOfPanelKey,
  load: (key) => {
    const separator = key.indexOf(":");
    const guildId = key.slice(0, separator);
    const panelId = Number(key.slice(separator + 1));
    const panel = stmt.panel.get(panelId, guildId);
    return panel ? { ...panel, options: stmt.panelOptionEmoji.all(panelId) } : null;
  },
});

export function cachedPanel(guildId: string, panelId: number): CachedPanel | null {
  return panelInfoCache.get(`${guildId}:${panelId}`);
}

export function reactionPanel(guildId: string, messageId: string): ReactionPanel | undefined {
  return reactionPanelCache.get(guildId).get(messageId);
}

export function invalidateReactionPanels(guildId: string): void {
  reactionPanelCache.deleteGuild(guildId);
  panelInfoCache.deleteGuild(guildId);
}

export function purgeConfigCaches(guildId: string): void {
  invalidateReactionPanels(guildId);
  invalidateAutoroleSettings(guildId);
  invalidateGuildLang(guildId);
  invalidateMusicSettings(guildId);
  invalidateLevelSettings(guildId);
  invalidateLoggingSettings(guildId);
  invalidateTempChannels(guildId);
  invalidateWelcomeSettings(guildId);
  invalidateAutomodSnapshot(guildId);
}
