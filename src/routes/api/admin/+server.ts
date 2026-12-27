import { adminRoute } from "#lib/guild-access.ts";
import { adminCache } from "#lib/admin-cache.ts";
import type { AdminDataDto } from "#contracts/dashboard.ts";
import { json } from "#lib/json.ts";

export const GET = adminRoute(async () => json<AdminDataDto>(await adminCache.get("admin")));
