export const DAY_MS = 86_400_000;

export const SELECT_OPTION_LIMIT = 25;
export const REACTION_OPTION_LIMIT = 20;
export const MAX_TIMEOUT_SECONDS = 2_419_200;
export const DEFAULT_TIMEOUT_SECONDS = 300;
export const DEFAULT_MUSIC_LEAVE_SECONDS = 300;
export const MIN_MUSIC_LEAVE_SECONDS = 30;
export const MAX_MUSIC_LEAVE_SECONDS = 3600;
export const BOT_TOKEN_ERROR = "Бот недоступен. Попробуйте позже.";
export const SERVER_FALLBACK_NAME = "Discord server";
export const MAX_BACKGROUND_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const DEFAULT_NOTIFY_TEMPLATE = "✅ Выдана роль **{role}**";

export const GITHUB_REPO = "https://github.com/VolRencs/GOPlay.bot";

export const discordInviteUrl = () => `https://discord.com/oauth2/authorize?client_id=${process.env.DISCORD_CLIENT_ID ?? ""}&scope=bot%20applications.commands&permissions=8`;

export const BUTTON_STYLE_IDS = { primary: 1, secondary: 2, success: 3, danger: 4 } as const;
export type ButtonStyleName = keyof typeof BUTTON_STYLE_IDS;
export const buttonStyleId = (name: ButtonStyleName): number => BUTTON_STYLE_IDS[name];

export function clampMusicSeconds(seconds: number): number {
  return seconds === 0 ? 0 : Math.max(MIN_MUSIC_LEAVE_SECONDS, Math.min(MAX_MUSIC_LEAVE_SECONDS, seconds));
}

export function clampNumber(value: unknown, fallback: number, min: number, max: number, mode: "exact" | "round" | "integer" = "exact"): number {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  if (mode === "integer" && !Number.isInteger(parsed)) return fallback;
  const next = mode === "round" ? Math.round(parsed) : parsed;
  return Math.min(max, Math.max(min, next));
}
