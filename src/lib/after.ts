import { logger } from "./logger.ts";

// SvelteKit/adapter-node has no dedicated `after` hook; fire-and-forget work keeps running
// after the response is sent because the process stays alive.
export function after(task: () => unknown): void {
  void Promise.resolve()
    .then(task)
    .catch(error => logger.error("[AFTER] Фоновая задача завершилась с ошибкой", error));
}
