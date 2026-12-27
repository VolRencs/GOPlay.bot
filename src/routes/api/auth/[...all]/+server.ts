import type { RequestHandler } from "@sveltejs/kit";
import { toSvelteKitHandler } from "better-auth/svelte-kit";
import { auth } from "#lib/auth.ts";

const handler: RequestHandler = toSvelteKitHandler(auth);
export const GET = handler;
export const POST = handler;
