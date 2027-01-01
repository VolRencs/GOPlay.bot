import { getMigrations } from "better-auth/db/migration";
import { betterAuth } from "better-auth";
import { symmetricEncrypt } from "better-auth/crypto";
import { authDb } from "../src/db/database.ts";
import { authConfig } from "../src/lib/auth-config.ts";

type TokenRow = { id: string; accessToken: string | null; refreshToken: string | null };

const config = authConfig();
const auth = betterAuth(config);
const { runMigrations } = await getMigrations(auth.options);
await runMigrations();
console.info("[INFO] Better Auth migrations applied");

const marker = "oauth_token_encryption_v1";
if (!authDb.prepare("SELECT 1 FROM _migrations WHERE name = ?").get(marker)) {
  const rows = authDb.prepare("SELECT id, accessToken, refreshToken FROM account").all() as unknown as TokenRow[];
  const looksEncrypted = (token: string) => token.startsWith("$ba$") || (token.length % 2 === 0 && /^[0-9a-f]+$/i.test(token));
  const encrypt = (token: string | null) => token && !looksEncrypted(token) ? symmetricEncrypt({ key: config.secret, data: token }) : Promise.resolve(token);
  const encrypted = await Promise.all(rows.map(async row => ({
    id: row.id,
    accessToken: await encrypt(row.accessToken),
    refreshToken: await encrypt(row.refreshToken),
  })));
  authDb.exec("BEGIN IMMEDIATE");
  try {
    const update = authDb.prepare("UPDATE account SET accessToken = ?, refreshToken = ? WHERE id = ?");
    for (const row of encrypted) update.run(row.accessToken, row.refreshToken, row.id);
    authDb.prepare("INSERT INTO _migrations(name, applied_at) VALUES (?, ?)").run(marker, Date.now());
    authDb.exec("COMMIT");
  } catch (error) {
    authDb.exec("ROLLBACK");
    throw error;
  }
  console.info(`[INFO] OAuth tokens encrypted for ${encrypted.length} account(s)`);
}
