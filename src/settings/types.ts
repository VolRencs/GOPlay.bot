import type { SettingsKey } from "#contracts/dashboard.ts";
import type { SettingsPutConfig } from "#lib/settings-route.ts";

export type SettingsSection<T> = SettingsPutConfig<T> & {
  key: SettingsKey;
  /** Optional GET payload override; defaults to load().state. */
  get?: (guildId: string) => unknown;
};
