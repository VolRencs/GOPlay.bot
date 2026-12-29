import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import { userPreferencesQueries } from "./db/statements.ts";
import { resolveSession } from "./lib/guild-access.ts";
import { logger } from "./lib/logger.ts";
import { DEFAULT_THEME, isThemeId, themeColor } from "./lib/themes.ts";

const fallbackCsp = [
  "default-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export const handle: Handle = async ({ event, resolve }) => {
  let pendingSession: Promise<Awaited<ReturnType<typeof resolveSession>>> | undefined;
  event.locals.session = () => (pendingSession ??= resolveSession(event.request.headers).catch(error => {
    logger.warn("[AUTH] Не удалось получить сессию", error);
    return null;
  }));

  let pendingTheme: Promise<Awaited<ReturnType<typeof resolveTheme>>> | undefined;
  const resolveTheme = async () => {
    try {
      const resolved = await event.locals.session();
      const saved = resolved?.discordAccount ? userPreferencesQueries.get.get(resolved.discordAccount.accountId)?.theme : undefined;
      return saved && isThemeId(saved) ? saved : DEFAULT_THEME;
    } catch (error) {
      logger.warn("[THEME] Не удалось получить тему", error);
      return DEFAULT_THEME;
    }
  };
  event.locals.theme = () => (pendingTheme ??= resolveTheme());

  const response = await resolve(event, {
    transformPageChunk: async ({ html }) => {
      const theme = await event.locals.theme();
      return html.replace("%goplay.theme%", theme).replace("%goplay.theme_color%", themeColor(theme));
    },
  });
  for (const [key, value] of Object.entries(securityHeaders)) {
    if (!response.headers.has(key)) response.headers.set(key, value);
  }
  if (!response.headers.has("content-security-policy")) response.headers.set("content-security-policy", fallbackCsp);
  return response;
};

export const handleError: HandleServerError = ({ kind, error }) => {
  if (kind === "unknown" || kind === "validation") logger.error("[SVELTEKIT]", error);
};
