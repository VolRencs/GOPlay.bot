import type { Client, ClientEvents, Interaction } from "discord.js";
import { runtime } from "./runtime/registry.ts";

export function on<K extends keyof ClientEvents>(
  _client: Client,
  event: K,
  tag: string,
  handler: (...args: ClientEvents[K]) => unknown,
  options: { order?: number } = {},
): void {
  runtime.on(event, tag, handler, options);
  runtime.attach(_client);
}

export function onOnce<K extends keyof ClientEvents>(
  _client: Client,
  event: K,
  tag: string,
  handler: (...args: ClientEvents[K]) => unknown,
  options: { order?: number } = {},
): void {
  runtime.on(event, tag, handler, { ...options, once: true });
  runtime.attach(_client);
}

export function onInteraction(tag: string, handler: (interaction: Interaction) => unknown): void {
  runtime.onInteraction(tag, handler);
}

export function registerInteractionDispatcher(client: Client): void {
  runtime.attach(client);
}
