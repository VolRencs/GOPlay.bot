import { existsSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

function findProjectRoot(start: string): string {
  let current = start;
  for (let depth = 0; depth < 12; depth++) {
    if (existsSync(join(current, "package.json")) && existsSync(join(current, "src", "db", "migrations"))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

export const projectRoot = findProjectRoot(import.meta.dirname);
export function projectPath(...parts: string[]): string {
  return join(projectRoot, ...parts);
}
export function resolveProjectPath(value: string): string {
  return isAbsolute(value) ? value : join(projectRoot, value);
}
