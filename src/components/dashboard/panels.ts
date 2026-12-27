import type { Component } from "svelte";
import type { TabKey } from "./tabs.ts";

const cache = new Map<TabKey, Component>();
const loaders: Record<TabKey, () => Promise<{ default: Component }>> = {
  stats: () => import("./StatsPanel.svelte") as Promise<{ default: Component }>,
  welcome: () => import("./WelcomePanel.svelte") as Promise<{ default: Component }>,
  automod: () => import("./AutomodTab.svelte") as Promise<{ default: Component }>,
  roles: () => import("./RolesTab.svelte") as Promise<{ default: Component }>,
  levels: () => import("./LevelsPanel.svelte") as Promise<{ default: Component }>,
  embeds: () => import("./EmbedsPanel.svelte") as Promise<{ default: Component }>,
  music: () => import("./MusicSettingsCard.svelte") as Promise<{ default: Component }>,
  events: () => import("./EventsPanel.svelte") as Promise<{ default: Component }>,
  logging: () => import("./LoggingPanel.svelte") as Promise<{ default: Component }>,
  tempchannels: () => import("./TempChannelsPanel.svelte") as Promise<{ default: Component }>,
  appeals: () => import("./AppealsPanel.svelte") as Promise<{ default: Component }>,
  audit: () => import("./AuditPanel.svelte") as Promise<{ default: Component }>,
  settings: () => import("./SettingsTab.svelte") as Promise<{ default: Component }>,
};

export async function loadPanel(tab: TabKey): Promise<Component> {
  const cached = cache.get(tab);
  if (cached) return cached;
  const component = (await loaders[tab]()).default;
  cache.set(tab, component);
  return component;
}
