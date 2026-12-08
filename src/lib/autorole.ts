import { stmt } from "../db/statements.ts";
import { ttlCacheSync } from "./cache.ts";
import { toAutoroleDto, type AutoroleDto } from "../contracts/roles.ts";

export function autoroleState(guildId: string): { state: AutoroleDto; exists: boolean } {
  const row = stmt.autoroleSettings.get(guildId);
  return { state: toAutoroleDto({ enabled: row?.enabled ?? 0, role_id: row?.role_id ?? null }), exists: Boolean(row) };
}

function loadAutorole(guildId: string): AutoroleDto {
  return autoroleState(guildId).state;
}

const cache = ttlCacheSync<string, AutoroleDto>(loadAutorole, 10_000);

export const autoroleSettingsFor = cache.get;
export const invalidateAutoroleSettings = cache.delete;
