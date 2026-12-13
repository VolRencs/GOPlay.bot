import { NextResponse } from "next/server.js";
import { adminRoute } from "#lib/guild-access.ts";
import { adminCache } from "#lib/admin-cache.ts";
import type { AdminDataDto } from "#contracts/dashboard.ts";

export const GET = adminRoute(async () => NextResponse.json<AdminDataDto>(await adminCache.get("admin")));
