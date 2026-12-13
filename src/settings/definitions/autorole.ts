import { stmt } from "#db/statements.ts";
import { fromAutoroleDto, parseAutoroleInput, type AutoroleDto } from "#contracts/roles.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { invalidateAutoroleSettings } from "#lib/autorole.ts";
import { resourceError, validateResources } from "#lib/guild-resources.ts";
import { jsonError } from "#lib/json.ts";
import { autoroleState, autoroleView } from "#lib/settings-views.ts";
import type { SettingsSection } from "../types.ts";

export const autoroleSection: SettingsSection<AutoroleDto> = {
  key: "autorole",
  load: guildId => autoroleState(guildId),
  parse: body => parseAutoroleInput(body),
  validate: async (guildId, value) => {
    if (!value.enabled) return null;
    if (!value.roleId) return jsonError("Выберите роль для автороли.");
    const result = await validateResources(guildId, { roles: { ids: [value.roleId], assignable: true } });
    return result.ok ? null : resourceError(result);
  },
  view: autoroleView,
  save: (guildId, state) => {
    const row = fromAutoroleDto(state);
    stmt.autoroleUpsert.run({ guild_id: guildId, enabled: row.enabled, role_id: row.role_id });
    invalidateAutoroleSettings(guildId);
  },
  section: AUDIT_SECTION.roles,
  prefix: "Автороль при входе: ",
};
