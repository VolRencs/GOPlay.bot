import type { Client } from "discord.js";
import { closeDatabase } from "../db/database.ts";
import { logger } from "../lib/logger.ts";
import { stopPerf } from "../lib/perf.ts";
import { destroyAllSessions, stopAndLeave } from "../lib/player/session.ts";
import { flushMessageCache, stopMessageCache } from "../db/message-cache.ts";
import { registerAutomod } from "./automod/index.ts";
import { flushPendingNativeEvents } from "./automod/sync.ts";
import { registerAppeals } from "./appeals/index.ts";
import { registerEvents, stopEvents, stopGuildEvents } from "./events/index.ts";
import { stopHeartbeat } from "./heartbeat.ts";
import { applyLevelUps, flushLevels, flushRewards, registerLevels, stopLevels } from "./levels/index.ts";
import { flushLogs } from "./logging/index.ts";
import { flushMetrics, stopMetrics } from "./metrics.ts";
import { registerMusic, stopMusic } from "./music/index.ts";
import { runtime } from "./runtime/registry.ts";
import { purgeConfigCaches } from "./self-roles.ts";
import { cleanupTempChannels, registerTempChannels, stopGuildTempChannels, stopTempChannels } from "./tempchannels/index.ts";

export type BotModule = {
  register?: (client: Client) => void;
  ready?: (client: Client) => void | Promise<void>;
  guildDelete?: (guildId: string) => void;
};

export const BOT_MODULES: readonly BotModule[] = [
  { register: registerAutomod },
  { guildDelete: stopAndLeave },
  { register: registerTempChannels, ready: cleanupTempChannels, guildDelete: stopGuildTempChannels },
  { register: registerMusic },
  { register: registerLevels },
  { register: registerAppeals },
  { register: registerEvents, guildDelete: stopGuildEvents },
  { guildDelete: purgeConfigCaches },
];

export function registerBotModules(client: Client): void {
  for (const module of BOT_MODULES) module.register?.(client);
}

export async function readyBotModules(client: Client): Promise<void> {
  for (const module of BOT_MODULES) await module.ready?.(client);
}

export function deleteGuildFromModules(guildId: string): void {
  for (const module of BOT_MODULES) module.guildDelete?.(guildId);
}

let shutdownPromise: Promise<void> | null = null;

function flushBuffers(stage: string): ReturnType<typeof flushLevels> {
  let levelUps: ReturnType<typeof flushLevels> = [];
  try { flushMetrics(); } catch (error) { logger.warn(`[METRICS] Не удалось слить метрики ${stage}`, error); }
  try { levelUps = flushLevels(); } catch (error) { logger.warn(`[LEVELS] Не удалось слить XP ${stage}`, error); }
  try { flushMessageCache(); } catch (error) { logger.warn(`[CACHE] Не удалось слить буфер ${stage}`, error); }
  return levelUps;
}

export function shutdownBot(client: Client, exitCode = 0): Promise<void> {
  shutdownPromise ??= runShutdown(client, exitCode);
  return shutdownPromise;
}

async function runShutdown(client: Client, exitCode: number): Promise<void> {
  // Stop accepting Discord events and timers before flushing so no new work arrives mid-shutdown.
  runtime.stop();
  stopPerf();
  await stopHeartbeat();
  stopMetrics();
  stopLevels();
  try { await stopEvents(); } catch (error) { logger.warn("[EVENTS] Не удалось завершить обновления событий", error); }
  try { await flushPendingNativeEvents(); } catch (error) { logger.warn("[AUTOMOD] Не удалось обработать отложенные события", error); }
  stopMusic();
  stopTempChannels();
  stopMessageCache();
  let levelUps = flushBuffers("при остановке");
  logger.info("Остановка бота...");
  try { await flushLogs(); } catch (error) { logger.warn("[LOG] Не удалось слить логи при остановке", error); }
  levelUps = levelUps.concat(flushBuffers("после отправки логов"));
  if (levelUps.length) {
    try { await applyLevelUps(client, levelUps); } catch (error) { logger.warn("[LEVELS] Не удалось обработать повышения при остановке", error); }
  }
  try { await flushRewards(); } catch (error) { logger.warn("[LEVELS] Не удалось дождаться наград при остановке", error); }
  destroyAllSessions();
  try { await client.destroy(); } catch (error) { logger.warn("[BOT] Ошибка при закрытии клиента", error); }
  closeDatabase();
  process.exit(exitCode);
}
