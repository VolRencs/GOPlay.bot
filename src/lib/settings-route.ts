import { createKeyedLock } from "./cache.ts";
import { withTransaction } from "../db/database.ts";
import { guildRoute } from "./guild-access.ts";
import { readJson } from "./http.ts";
import { jsonError, stableJson, type ParseResult } from "./json.ts";
import { recordDashboardDiff } from "./dashboard-audit.ts";
import { bumpSettingsVersion } from "./settings-cache.ts";
import type { SettingsKey } from "#contracts/dashboard.ts";

type Loaded<T> = { state: T; exists: boolean };

export type SettingsPutConfig<T> = {
  load(guildId: string): Loaded<T>;
  parse(body: unknown, guildId: string, current: T): ParseResult<T>;
  validate?: (guildId: string, value: T) => Promise<Response | null>;
  view(state: T): Record<string, unknown>;
  respond?(guildId: string, state: T): Record<string, unknown>;
  save(guildId: string, state: T): void;
  key?: string;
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

const settingsLocks = createKeyedLock();
export function withSettingsLock<T>(guildId: string, section: string, fn: () => Promise<T> | T): Promise<T> {
  return settingsLocks(`${guildId}:${section}`, async () => fn());
}

export function settingsPutRoute<T>(config: SettingsPutConfig<T>) {
  return guildRoute(async (request, { guildId, user }) => {
    const body = await readJson<unknown>(request);
    return withSettingsLock(guildId, config.key ?? config.section, async () => {
      const current = config.load(guildId);
      const parsed = config.parse(body, guildId, current.state);
      if (!parsed.ok) return jsonError(parsed.error);
      const next = parsed.value;
      const before = config.view(current.state);
      const after = config.view(next);
      if ((current.exists || !config.saveMissing) && stableJson(before, config.sortArrays) === stableJson(after, config.sortArrays)) {
        return Response.json({ ok: true, unchanged: true, ...config.respond?.(guildId, next) });
      }
      const invalid = config.validate ? await config.validate(guildId, next) : null;
      if (invalid) return invalid;
      return withTransaction(() => {
        config.save(guildId, next);
        bumpSettingsVersion(guildId);
        recordDashboardDiff(guildId, user, config.section, config.prefix, before, after, config.opaque, true);
        return Response.json({ ok: true, ...config.respond?.(guildId, next) });
      });
    });
  });
}

export type SettingsSection<T> = SettingsPutConfig<T> & {
  key: SettingsKey;
  /** Optional GET payload override; defaults to load().state. */
  get?: (guildId: string) => unknown;
};
