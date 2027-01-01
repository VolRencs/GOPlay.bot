import assert from "node:assert/strict";
import { test } from "node:test";
import { useTempDb } from "./helpers.ts";

useTempDb("goplay-auth-config-");

process.env.BETTER_AUTH_URL = "https://app.test";
process.env.BETTER_AUTH_SECRET = "test-secret-at-least-32-characters-long";
process.env.DISCORD_CLIENT_ID = "123456789012345678";
process.env.DISCORD_CLIENT_SECRET = "test-discord-client-secret";

const { betterAuth } = await import("better-auth");
const { getMigrations } = await import("better-auth/db/migration");
const { authConfig } = await import("../src/lib/auth-config.ts");

test("authConfig: включает шифрование OAuth-токенов и игнорирует клиентские scopes", async () => {
  const config = authConfig();
  assert.equal(config.account.encryptOAuthTokens, true);
  assert.equal(config.onAPIError?.errorURL, "/login");

  const auth = betterAuth(config);
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();

  const response = await auth.handler(new Request("https://app.test/api/auth/sign-in/social", {
    method: "POST",
    headers: { origin: "https://app.test", "content-type": "application/json" },
    body: JSON.stringify({ provider: "discord", callbackURL: "/dashboard", scopes: ["connections"] }),
  }));
  assert.equal(response.status, 200);
  const data = await response.json() as { url?: string };
  assert.ok(data.url, "sign-in/social должен вернуть OAuth URL");
  const scopes = new URL(data.url).searchParams.get("scope")?.split(" ") ?? [];
  assert.equal(scopes.includes("connections"), false);
  assert.ok(scopes.includes("identify"));
  assert.ok(scopes.includes("guilds"));

  const callback = await auth.handler(new Request("https://app.test/api/auth/callback/discord?code=x&state=y"));
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get("location"), "/login?error=state_mismatch");
});
