import { markAchievementAnnounced, pendingAchievementRows } from "../../db/achievements.ts";
import { isAchievementSeriesKey } from "../../contracts/achievements.ts";
import { logger } from "../../lib/logger.ts";
import { resolveChannel } from "../logging/index.ts";
import { runtime } from "../runtime/registry.ts";
import { achievementsSettingsFor } from "../../settings/index.ts";
import { achievementTier, ACHIEVEMENT_SERIES_MAP, maxTierOf } from "../../lib/achievements/catalog.ts";
import { rankCardDesign } from "../../lib/rank/designs.ts";
import { achievementsTr } from "../../lib/i18n.ts";
import { guildLang } from "../../lib/i18n.ts";
import { trFor } from "../../lib/i18n.ts";
import { userRef } from "../../lib/format.ts";

type PendingRow = ReturnType<typeof pendingAchievementRows>[number];

async function processRow(row: PendingRow): Promise<void> {
  const at = Date.now();
  const seriesKey = row.series_key;
  if (!isAchievementSeriesKey(seriesKey)) {
    markAchievementAnnounced(row.guild_id, row.user_id, seriesKey, row.tier, at);
    return;
  }
  const series = ACHIEVEMENT_SERIES_MAP[seriesKey];
  const tier = achievementTier(series, row.tier);
  if (!tier) {
    markAchievementAnnounced(row.guild_id, row.user_id, seriesKey, row.tier, at);
    return;
  }
  const config = achievementsSettingsFor(row.guild_id);
  const seriesEnabled = config.series.find(entry => entry.key === seriesKey)?.enabled !== false;
  if (!config.enabled || !config.notifyEnabled || !config.notifyChannelId || !seriesEnabled) {
    markAchievementAnnounced(row.guild_id, row.user_id, seriesKey, row.tier, at);
    return;
  }
  const channel = await resolveChannel(config.notifyChannelId);
  if (!channel) {
    logger.warn("[ACHIEVEMENTS] Канал уведомлений недоступен", row.guild_id, config.notifyChannelId);
    markAchievementAnnounced(row.guild_id, row.user_id, seriesKey, row.tier, at);
    return;
  }
  const lang = guildLang(row.guild_id);
  const t = trFor(achievementsTr, lang);
  const maxTier = row.tier >= maxTierOf(series);
  const cardTitle = maxTier ? rankCardDesign(series.cardId)?.title[lang] ?? series.cardId : "";
  const content = maxTier
    ? t("announceMax", { user: userRef(row.user_id), series: series.title[lang], card: cardTitle })
    : t("announceTier", { user: userRef(row.user_id), series: series.title[lang], title: tier.title[lang], tier: String(row.tier) });
  try {
    await channel.send({ content, allowedMentions: { parse: [], users: [row.user_id] } });
  } catch (error) {
    logger.warn("[ACHIEVEMENTS] Не удалось отправить уведомление", row.guild_id, row.user_id, seriesKey, error);
  } finally {
    markAchievementAnnounced(row.guild_id, row.user_id, seriesKey, row.tier, at);
  }
}

export async function processPendingAchievements(): Promise<void> {
  const rows = pendingAchievementRows(50);
  for (const row of rows) await processRow(row);
}

export function registerAchievements(): void {
  runtime.timer("achievements:announce", 15_000, "ACHIEVEMENTS:ANNOUNCE", () => {
    void processPendingAchievements().catch(error => logger.warn("[ACHIEVEMENTS] Ошибка обработки очереди уведомлений", error));
  });
}
