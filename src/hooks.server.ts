import { dev } from "$app/env";
import type { Handle } from "@sveltejs/kit/hooks";
import { userPreferencesQueries } from "./db/statements.ts";
import { resolveSession } from "./lib/guild-access.ts";
import { logger } from "./lib/logger.ts";
import { DEFAULT_THEME, isThemeId, themeColor } from "./lib/themes.ts";

const scriptSrc = dev
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";
const csp = [
  "default-src 'self'",
  scriptSrc,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' https://discord.com https://cdn.discordapp.com${dev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": csp,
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
  return response;
};
