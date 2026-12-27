import { betterAuth } from "better-auth";
import { sveltekitCookies } from "better-auth/svelte-kit";
import { getRequestEvent } from "$app/server";
import { authConfig } from "./auth-config.ts";

export const auth = betterAuth(authConfig([sveltekitCookies(getRequestEvent)]));
