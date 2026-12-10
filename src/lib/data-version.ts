import { stmt } from "../db/statements.ts";

/** SQLite increments data_version for changes made by other connections. */
export function dataVersion(): number {
  return stmt.dataVersion.get()!.data_version;
}
