// See https://svelte.dev/docs/kit/types#app.d.ts
import type { resolveSession } from "./lib/guild-access.ts";
import type { ThemeId } from "./lib/themes.ts";

type Session = Awaited<ReturnType<typeof resolveSession>>;

declare global {
  namespace App {
    interface Locals {
      session: () => Promise<Session>;
      theme: () => Promise<ThemeId>;
    }
  }
}

export {};
