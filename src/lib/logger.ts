import { styleText } from "node:util";

type Level = "debug" | "info" | "warn" | "error";
type Threshold = Level | "silent";

const LEVEL_ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };

function threshold(): Threshold {
  const configured = process.env.LOG_LEVEL?.toLowerCase();
  if (configured === "silent") return "silent";
  if (configured === "debug" || configured === "info" || configured === "warn" || configured === "error") return configured;
  return process.env.DEBUG === "1" ? "debug" : "info";
}

const LEVELS: Record<Level, { color: "cyan" | "yellow" | "red" | "gray"; label: string }> = {
  debug: { color: "gray", label: "DEBUG" },
  info: { color: "cyan", label: "INFO" },
  warn: { color: "yellow", label: "WARN" },
  error: { color: "red", label: "ERROR" },
};

const colorEnabled = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

function timestamp() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${pad(d.getFullYear())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

function safeString(value: unknown): string {
  if (typeof value === "string") return value;
  if (Error.isError(value)) return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ""}`;
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
}

function emit(level: Level, parts: unknown[]) {
  const limit = threshold();
  if (limit === "silent" || LEVEL_ORDER[level] < LEVEL_ORDER[limit]) return;
  const line = parts.map(safeString).join(" ");
  const stamp = timestamp();
  const { color, label } = LEVELS[level];
  const prefix = `${stamp} [${label.padEnd(5)}]`;
  const colored = colorEnabled ? `${styleText(color, prefix)} ${line}` : `${prefix} ${line}`;
  if (level === "error") console.error(colored);
  else if (level === "warn") console.warn(colored);
  else console.log(colored);
}

export const logger = {
  debug: (...parts: unknown[]) => emit("debug", parts),
  info: (...parts: unknown[]) => emit("info", parts),
  warn: (...parts: unknown[]) => emit("warn", parts),
  error: (...parts: unknown[]) => emit("error", parts),
  warnEvery(count: number, everyN: number, ...parts: unknown[]): number {
    const next = count + 1;
    if (next === 1 || next % everyN === 0) emit("warn", [...parts, `повтор #${next}`]);
    return next;
  },
};
