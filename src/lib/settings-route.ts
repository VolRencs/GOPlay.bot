import { withKeyLock } from "./cache.ts";
import { guildRoute } from "./guild-access.ts";
import { readJson } from "./http.ts";
import { jsonError, stableJson, type ParseResult } from "./json.ts";
import { commitGuildChange, recordDashboardDiff } from "./dashboard-audit.ts";
import type { SettingsKey } from "#contracts/dashboard.ts";

type Loaded<T> = { state: T; exists: boolean };

type SettingsPutConfig<T> = {
  load(guildId: string): Loaded<T>;
  parse(body: unknown, guildId: string, current: T): ParseResult<T>;
  validate?: (guildId: string, value: T) => Promise<void> | void;
  view(state: T): Record<string, unknown>;
  respond?(guildId: string, state: T): Record<string, unknown>;
  save(guildId: string, state: T): void;
  key: string;
  section: string;
  prefix: string;
  opaque?: Record<string, string>;
  saveMissing?: boolean;
  sortArrays?: boolean;
};

type SettingsGetConfig<T> = {
  load: (guildId: string) => Loaded<T>;
  get?: (guildId: string) => unknown;
};

export function settingsGetRoute<T>(config: SettingsGetConfig<T>) {
  return guildRoute((_, { guildId }) => Response.json(config.get ? config.get(guildId) : config.load(guildId).state));
}

export function withSettingsLock<T>(guildId: string, section: string, fn: () => Promise<T> | T): Promise<T> {
  return withKeyLock(`${guildId}:${section}`, async () => fn());
}

type SettingsActor = { guildId: string; user: { id: string; name: string } };

/** Testable PUT pipeline: parse, validate, atomic save with version bump and audit. */
export async function handleSettingsPut<T>(config: SettingsPutConfig<T>, request: Request, { guildId, user }: SettingsActor): Promise<Response> {
  const body = await readJson<unknown>(request);
  return withSettingsLock(guildId, config.key, async () => {
    const current = config.load(guildId);
    const parsed = config.parse(body, guildId, current.state);
    if (!parsed.ok) return jsonError(parsed.error);
    const next = parsed.value;
    const before = config.view(current.state);
    const after = config.view(next);
    if ((current.exists || !config.saveMissing) && stableJson(before, config.sortArrays) === stableJson(after, config.sortArrays)) {
      return Response.json({ ok: true, unchanged: true, ...config.respond?.(guildId, next) });
    }
    await config.validate?.(guildId, next);
    commitGuildChange(guildId, () => config.save(guildId, next), () => {
      recordDashboardDiff(guildId, user, config.section, config.prefix, before, after, config.opaque, true);
    });
    return Response.json({ ok: true, ...config.respond?.(guildId, next) });
  });
}

export function settingsPutRoute<T>(config: SettingsPutConfig<T>) {
  return guildRoute((request, { guildId, user }) => handleSettingsPut(config, request, { guildId, user }));
}

export type SettingsSection<T> = SettingsPutConfig<T> & {
  key: SettingsKey;
  /** Optional GET payload override; defaults to load().state. */
  get?: (guildId: string) => unknown;
};
