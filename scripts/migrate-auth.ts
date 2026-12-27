import { getMigrations } from "better-auth/db/migration";
import { betterAuth } from "better-auth";
import { authConfig } from "../src/lib/auth-config.ts";

const auth = betterAuth(authConfig());
const { runMigrations } = await getMigrations(auth.options);
await runMigrations();
console.info("[INFO] Better Auth migrations applied");
