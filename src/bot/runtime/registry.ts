import { Events, type Client, type ClientEvents, type Interaction } from "discord.js";
import { guard } from "../../lib/errors.ts";

type EventName = keyof ClientEvents;

type EventBinding = {
  tag: string;
  handler: (...args: unknown[]) => unknown;
  order: number;
  once: boolean;
};

type InteractionHandler = (interaction: Interaction) => unknown;

export class BotRuntime {
  private handlers = new Map<EventName, EventBinding[]>();
  private listened = new Set<EventName>();
  private interactions: { tag: string; handler: InteractionHandler }[] = [];
  private timers = new Map<string, NodeJS.Timeout>();
  private client: Client | null = null;
  private attached = false;
  private stopped = false;
  private listeners: { event: EventName; listener: (...args: unknown[]) => void }[] = [];
  private interactionListener: ((interaction: Interaction) => void) | null = null;

  on<K extends EventName>(
    event: K,
    tag: string,
    handler: (...args: ClientEvents[K]) => unknown,
    options: { order?: number; once?: boolean } = {},
  ): void {
    if (this.stopped) return;
    const bindings = this.handlers.get(event) ?? [];
    bindings.push({
      tag,
      handler: handler as (...args: unknown[]) => unknown,
      order: options.order ?? 0,
      once: options.once ?? false,
    });
    bindings.sort((left, right) => left.order - right.order);
    this.handlers.set(event, bindings);
    if (this.attached) this.ensureListener(event);
  }

  onInteraction(tag: string, handler: InteractionHandler): void {
    if (!this.stopped) this.interactions.push({ tag, handler });
  }

  timer(name: string, intervalMs: number, tag: string, handler: () => unknown): void {
    if (this.stopped) return;
    this.clearTimer(name);
    this.timers.set(name, setInterval(() => guard(tag, handler), intervalMs).unref());
  }

  clearTimer(name: string): void {
    const timer = this.timers.get(name);
    if (!timer) return;
    clearInterval(timer);
    this.timers.delete(name);
  }

  stopTimers(): void {
    for (const timer of this.timers.values()) clearInterval(timer);
    this.timers.clear();
  }

  /** Stops event delivery and clears timers; used on shutdown before flushing buffers. */
  stop(): void {
    this.stopped = true;
    this.stopTimers();
    if (this.client) {
      for (const { event, listener } of this.listeners) this.client.off(event as never, listener as never);
      if (this.interactionListener) this.client.off(Events.InteractionCreate, this.interactionListener as never);
    }
    this.listeners = [];
    this.interactionListener = null;
    this.listened.clear();
    this.client = null;
    this.attached = false;
  }

  attach(client: Client): void {
    if (this.attached || this.stopped) return;
    this.attached = true;
    this.client = client;
    for (const event of this.handlers.keys()) this.ensureListener(event);
    this.interactionListener = interaction => {
      if (this.stopped) return;
      for (const entry of [...this.interactions]) guard(entry.tag, () => entry.handler(interaction));
    };
    client.on(Events.InteractionCreate, this.interactionListener);
  }

  private ensureListener(event: EventName): void {
    if (this.listened.has(event) || !this.client) return;
    this.listened.add(event);
    const listener = (...args: unknown[]) => {
      if (this.stopped) return;
      const bindings = this.handlers.get(event);
      if (!bindings) return;
      if (event === Events.GuildDelete || event === Events.GuildCreate) {
        const guild = args[0] as { available?: boolean } | undefined;
        if (guild && guild.available === false) return;
      }
      for (const binding of [...bindings]) {
        if (binding.once) {
          const index = bindings.indexOf(binding);
          if (index !== -1) bindings.splice(index, 1);
        }
        guard(binding.tag, () => binding.handler(...args));
      }
    };
    this.listeners.push({ event, listener });
    this.client.on(event as never, listener as never);
  }
}

export const runtime = new BotRuntime();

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
