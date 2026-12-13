import { autoroleSection as autorole } from "./definitions/autorole.ts";
import { langSection as lang } from "./definitions/lang.ts";
import { levelsSection as levels } from "./definitions/levels.ts";
import { loggingSection as logging } from "./definitions/logging.ts";
import { musicSection as music } from "./definitions/music.ts";
import { tempchannelsSection as tempchannels } from "./definitions/tempchannels.ts";
import { welcomeSection as welcome } from "./definitions/welcome.ts";

export const SETTINGS_SECTIONS = {
  autorole,
  lang,
  levels,
  logging,
  music,
  tempchannels,
  welcome,
} as const;

export const {
  autorole: autoroleSection,
  lang: langSection,
  levels: levelsSection,
  logging: loggingSection,
  music: musicSection,
  tempchannels: tempchannelsSection,
  welcome: welcomeSection,
} = SETTINGS_SECTIONS;

export type { SettingsSection } from "./types.ts";
