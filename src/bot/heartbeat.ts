import { rmSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { logger } from "../lib/logger.ts";
import { projectPath } from "../lib/paths.ts";
import { writeFileAtomic } from "../lib/uploads.ts";
import { runtime } from "./runtime/registry.ts";

const FILE = projectPath("data", "heartbeat");
const startedAt = Date.now();
let failures = 0;
let started = false;
let stopped = false;
let inFlight: Promise<void> | null = null;

async function write() {
  if (stopped) return;
  try {
    await mkdir(dirname(FILE), { recursive: true });
    await writeFileAtomic(FILE, JSON.stringify({ startedAt, ts: Date.now() }));
    failures = 0;
  } catch (error) {
    failures = logger.warnEvery(failures, 10, "[HEARTBEAT] Не удалось записать файл", error);
  }
}

function scheduleWrite(): void {
  if (stopped || inFlight) return;
  inFlight = write().finally(() => { inFlight = null; });
}

export function startHeartbeat() {
  if (started) return;
  started = true;
  stopped = false;
  scheduleWrite();
  runtime.timer("heartbeat", 60_000, "HEARTBEAT", scheduleWrite);
}

export async function stopHeartbeat(): Promise<void> {
  stopped = true;
  started = false;
  runtime.clearTimer("heartbeat");
  await inFlight;
  try { rmSync(FILE, { force: true }); } catch (error) { logger.warn("[HEARTBEAT] Не удалось удалить файл", error); }
}
