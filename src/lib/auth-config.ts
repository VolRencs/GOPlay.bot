import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { authDb } from "../db/database.ts";

type AuthPlugins = NonNullable<Parameters<typeof betterAuth>[0]>["plugins"];

export function authConfig(plugins: AuthPlugins = []) {
  const baseURL = process.env.BETTER_AUTH_URL;
  const secret = process.env.BETTER_AUTH_SECRET;
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  if (!baseURL) throw new Error("BETTER_AUTH_URL is required");
  if (!secret) throw new Error("BETTER_AUTH_SECRET is required");
  if (!clientId || !clientSecret) throw new Error("DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET are required");

  return {
    database: authDb,
    secret,
    baseURL,
    account: { storeAccountCookie: false, encryptOAuthTokens: true },
    advanced: {
      // Nginx overwrites X-Real-IP. If Cloudflare proxies the origin, configure nginx
      // real_ip (or a trusted CF-Connecting-IP setup) so this is the client address, not an edge IP.
      ipAddress: { ipAddressHeaders: ["x-real-ip"] },
    },
    onAPIError: { errorURL: "/login" },
    hooks: {
      before: createAuthMiddleware(async ctx => {
        if (ctx.path !== "/sign-in/social") return;
        const body = ctx.body as Record<string, unknown> | null | undefined;
        if (body && typeof body === "object") delete body.scopes;
      }),
    },
    plugins,
    socialProviders: {
      discord: {
        clientId,
        clientSecret,
        scope: ["identify", "guilds"],
        prompt: "consent",
      },
    },
  } satisfies Parameters<typeof betterAuth>[0];
}
