const dateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const number = new Intl.NumberFormat("ru-RU");
const day = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
const megabyte = new Intl.NumberFormat("ru-RU", { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
const kilobyte = new Intl.NumberFormat("ru-RU", { style: "unit", unit: "kilobyte", maximumFractionDigits: 0 });

export const formatTime = (timestamp: number): string =>
  Number.isFinite(timestamp) && Math.abs(timestamp) <= 8_640_000_000_000_000 ? dateTime.format(timestamp) : "—";

export const isoDayOf = (date: Date): string => date.toISOString().slice(0, 10);
export const isoDay = (at = Date.now()): string => isoDayOf(new Date(at));

export const storedReason = (reason: string | null | undefined): string | null => {
  const value = reason?.trim();
  return value && value !== "—" ? value : null;
};

export const displayReason = (reason: string | null | undefined, fallback = "Без причины"): string =>
  storedReason(reason) ?? fallback;

export const formatDay = (isoDay: string): string => day.format(new Date(`${isoDay}T00:00:00Z`));

export const formatNumber = (value: number): string => number.format(value);

export const formatBytes = (bytes: number): string => bytes <= 0
  ? "0 Б"
  : bytes >= 1024 * 1024
    ? megabyte.format(bytes / (1024 * 1024))
    : kilobyte.format(Math.max(1, Math.round(bytes / 1024)));

export function parsePagination(searchParams: URLSearchParams, options: { defaultLimit?: number } = {}) {
  const defaultLimit = options.defaultLimit ?? 50;
  const rawLimit = Number(searchParams.get("limit"));
  const rawOffset = Number(searchParams.get("offset"));
  const limit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(200, rawLimit) : defaultLimit;
  const offset = Number.isSafeInteger(rawOffset) && rawOffset > 0 ? Math.min(10_000_000, rawOffset) : 0;
  return { limit, offset };
}

export const formatLeaveAfter = (seconds: number): string =>
  seconds === 0 ? "выключен" : seconds % 60 === 0 ? `${seconds / 60} мин` : `${seconds} с`;

export const guildIconUrl = (guildId: string, icon: string | null | undefined): string | null =>
  icon ? `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=128` : null;

export const channelRef = (id: string): string => `<#${id}>`;
export const roleRef = (id: string): string => `<@&${id}>`;
export const userRef = (id: string): string => `<@${id}>`;

export function progressBar(current: number, total: number, width: number, fullWhenZero = false): string {
  const filled = total > 0
    ? Math.min(width, Math.max(0, Math.round((current / total) * width)))
    : fullWhenZero ? width : 0;
  return "▰".repeat(filled) + "▱".repeat(width - filled);
}
