import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";

const mode = process.argv[2];
if (mode !== "dev" && mode !== "start") throw new Error("run-both: expected dev|start");

const root = join(import.meta.dirname, "..");
try { process.loadEnvFile(join(root, ".env")); } catch { /* .env is optional */ }

const host = process.env.HOST ?? "127.0.0.1";
const port = process.env.PORT ?? "3000";
const serverArgs = mode === "dev"
  ? [join(root, "node_modules", "vite", "bin", "vite.js"), "dev", "--host", host, "--port", port, "--strictPort"]
  : [join(root, "build", "index.js")];
const serverEnv = {
  ...process.env,
  HOST: host,
  PORT: port,
  PROTOCOL_HEADER: process.env.PROTOCOL_HEADER ?? "x-forwarded-proto",
  // The app accepts 32 MiB forms; the proxy/adapter cap leaves room for multipart overhead.
  BODY_SIZE_LIMIT: process.env.BODY_SIZE_LIMIT ?? "34M",
};
const children: ChildProcess[] = [
  spawn(process.execPath, serverArgs, { stdio: "inherit", cwd: root, env: serverEnv }),
  spawn(process.execPath, ["--env-file-if-exists=.env", join(root, "src", "bot", "index.ts")], { stdio: "inherit", cwd: root }),
];

function killChildren(targets: ChildProcess[], signal: NodeJS.Signals): void {
  for (const child of targets) child.kill(signal);
  setTimeout(() => {
    for (const child of targets) if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }, 25_000).unref();
}

let stopping = false;
const stop = (signal: NodeJS.Signals) => {
  if (stopping) return;
  stopping = true;
  killChildren(children, signal);
};
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

const failPeer = (child: ChildProcess) => {
  if (stopping) return;
  stopping = true;
  killChildren(children.filter(peer => peer !== child), "SIGTERM");
};

for (const child of children) {
  child.on("error", error => { console.error("[run-both]", error); failPeer(child); process.exitCode = 1; });
  child.on("exit", code => {
    const unexpected = !stopping;
    failPeer(child);
    if (unexpected) process.exitCode = 1;
    else if (code !== null && code !== 0) process.exitCode = code;
  });
}
