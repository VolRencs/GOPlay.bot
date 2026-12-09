import { rmSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { logger } from "../lib/logger.ts";
import { writeFileAtomic } from "../lib/uploads.ts";

const FILE = join(process.cwd(), "data", "heartbeat");
const startedAt = Date.now();
let failures = 0;
let timer: ReturnType<typeof setInterval> | null = null;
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
  if (timer) return;
  stopped = false;
  scheduleWrite();
  timer = setInterval(scheduleWrite, 60_000).unref();
}

export async function stopHeartbeat(): Promise<void> {
  stopped = true;
  if (timer) { clearInterval(timer); timer = null; }
  await inFlight;
  try { rmSync(FILE, { force: true }); } catch (error) { logger.warn("[HEARTBEAT] Не удалось удалить файл", error); }
}
