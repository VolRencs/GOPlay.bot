import { existsSync } from "node:fs";
import { join } from "node:path";
import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

// Vite exposes .env only through import.meta.env, while this project's server code reads process.env.
const envFile = join(process.cwd(), ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig(({ command }) => {
  const dev = command === "serve";
  const connectSources = ["self", "https://discord.com", "https://cdn.discordapp.com"];
  return {
    plugins: [
      sveltekit({
        adapter: adapter(),
        compilerOptions: { runes: true },
        csp: {
          mode: "auto",
          directives: {
            "default-src": ["self"],
            "script-src": dev ? ["self", "unsafe-inline", "unsafe-eval"] : ["self"],
            "style-src": ["self", "unsafe-inline"],
            "img-src": ["self", "data:", "blob:", "https:"],
            "font-src": ["self", "data:"],
            "connect-src": dev ? [...connectSources, "ws:", "wss:"] : connectSources,
            "object-src": ["none"],
            "frame-ancestors": ["none"],
            "frame-src": ["none"],
            "base-uri": ["self"],
            "form-action": ["self"],
          },
        },
      }),
    ],
    ssr: {
      external: ["welcome-render", "ytrust"],
    },
  };
});
