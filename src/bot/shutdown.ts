import type { Client } from "discord.js";
import { closeDatabase } from "../db/database.ts";
import { logger } from "../lib/logger.ts";
import { flushMetrics, stopMetrics } from "./metrics.ts";
import { applyLevelUps, flushLevels, flushRewards, stopLevels } from "./levels/index.ts";
import { flushMessageCache, stopMessageCache } from "../db/message-cache.ts";
import { flushLogs } from "./logging/index.ts";
import { stopEvents } from "./events/index.ts";
import { stopPendingNativeEvents } from "./automod/sync.ts";
import { destroyAllSessions } from "../lib/player/index.ts";
import { stopHeartbeat } from "./heartbeat.ts";
import { runtime } from "./runtime/registry.ts";
import { stopMusic } from "./music/index.ts";
import { stopTempChannels } from "./tempchannels/index.ts";

let shuttingDown = false;

function flushBuffers(stage: string): ReturnType<typeof flushLevels> {
  let levelUps: ReturnType<typeof flushLevels> = [];
  try { flushMetrics(); } catch (error) { logger.warn(`[METRICS] Не удалось слить метрики ${stage}`, error); }
  try { levelUps = flushLevels(); } catch (error) { logger.warn(`[LEVELS] Не удалось слить XP ${stage}`, error); }
  try { flushMessageCache(); } catch (error) { logger.warn(`[CACHE] Не удалось слить буфер ${stage}`, error); }
  return levelUps;
}

export async function shutdown(client: Client, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  await stopHeartbeat();
  stopMetrics();
  stopLevels();
  stopEvents();
  stopPendingNativeEvents();
  stopMusic();
  stopTempChannels();
  runtime.stopTimers();
  stopMessageCache();
  let levelUps = flushBuffers("при остановке");
  logger.info("Остановка бота...");
  try { await flushLogs(2_000); } catch (error) { logger.warn("[LOG] Не удалось слить логи при остановке", error); }
  // Events may have arrived while logs were draining; flush the final window once more.
  levelUps = levelUps.concat(flushBuffers("после отправки логов"));
  if (levelUps.length) {
    try { await applyLevelUps(client, levelUps); } catch (error) { logger.warn("[LEVELS] Не удалось обработать повышения при остановке", error); }
  }
  try { await flushRewards(); } catch (error) { logger.warn("[LEVELS] Не удалось дождаться наград при остановке", error); }
  destroyAllSessions();
  // Session teardown notifies the music panel and may schedule one last debounce.
  stopMusic();
  try { await client.destroy(); } catch (error) { logger.warn("[BOT] Ошибка при закрытии клиента", error); }
  closeDatabase();
  process.exit(exitCode);
}
