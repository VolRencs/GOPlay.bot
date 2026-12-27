import { existsSync } from "node:fs";
import { join } from "node:path";
import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

// Next.js used to load .env automatically for dev/build. SvelteKit/Vite only expose
// .env through import.meta.env, while this project's server code reads process.env.
const envFile = join(process.cwd(), ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  plugins: [
    sveltekit({
      adapter: adapter(),
    }),
  ],
  ssr: {
    external: ["welcome-render", "ytrust"],
  },
});
