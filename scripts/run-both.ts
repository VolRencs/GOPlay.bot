import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";

const mode = process.argv[2];
if (mode !== "dev" && mode !== "start") throw new Error("run-both: expected dev|start");

const root = join(import.meta.dirname, "..");
const nextArgs = [mode, "-H", "127.0.0.1"];
const children: ChildProcess[] = [
  spawn(join(root, "node_modules", ".bin", "next"), nextArgs, { stdio: "inherit", cwd: root }),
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
  child.on("exit", (code, signal) => {
    const unexpected = !stopping;
    failPeer(child);
    if (unexpected) process.exitCode = 1;
    else if (code !== null && code !== 0) process.exitCode = code;
    else if (signal) process.exitCode = 1;
  });
}
