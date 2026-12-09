import { invalidateAutoroleSettings } from "#lib/autorole.ts";
import { fromAutoroleDto, parseAutoroleInput, type AutoroleDto } from "#contracts/roles.ts";
import { settingsGetRoute, settingsPutRoute } from "#lib/settings-route.ts";
import { autoroleState, autoroleView } from "#lib/settings-views.ts";
import { AUDIT_SECTION } from "#lib/audit-sections.ts";
import { stmt } from "#db/statements.ts";
import { resourceError, validateResources } from "#lib/guild-resources.ts";

export const GET = settingsGetRoute(guildId => autoroleState(guildId).state);

export const PUT = settingsPutRoute<AutoroleDto>({
  load: guildId => autoroleState(guildId),
  parse: body => parseAutoroleInput(body),
  validate: async (guildId, value) => {
    if (!value.roleId) return null;
    const result = await validateResources(guildId, { roles: { ids: [value.roleId], assignable: true } });
    return result.ok ? null : resourceError(result);
  },
  view: autoroleView,
  save: (guildId, state) => {
    const row = fromAutoroleDto(state);
    stmt.autoroleUpsert.run({ guild_id: guildId, enabled: row.enabled, role_id: row.role_id, updated_at: Date.now() });
    invalidateAutoroleSettings(guildId);
  },
  section: AUDIT_SECTION.roles,
  prefix: "Автороль при входе: ",
});
