import { Events, type Client, type ClientEvents, type Interaction } from "discord.js";
import { guard } from "../../lib/errors.ts";

type EventName = keyof ClientEvents;

type EventBinding = {
  tag: string;
  handler: (...args: unknown[]) => unknown;
  order: number;
  once: boolean;
  fired: boolean;
};

type InteractionHandler = (interaction: Interaction) => unknown;

type RuntimeTimer = { tag: string; intervalMs: number; timer: NodeJS.Timeout };

export class BotRuntime {
  private handlers = new Map<EventName, EventBinding[]>();
  private listened = new Set<EventName>();
  private interactions: { tag: string; handler: InteractionHandler }[] = [];
  private timers = new Map<string, RuntimeTimer>();
  private client: Client | null = null;
  private attached = false;

  on<K extends EventName>(
    event: K,
    tag: string,
    handler: (...args: ClientEvents[K]) => unknown,
    options: { order?: number; once?: boolean } = {},
  ): void {
    const bindings = this.handlers.get(event) ?? [];
    bindings.push({
      tag,
      handler: handler as (...args: unknown[]) => unknown,
      order: options.order ?? 0,
      once: options.once ?? false,
      fired: false,
    });
    bindings.sort((left, right) => left.order - right.order);
    this.handlers.set(event, bindings);
    if (this.attached) this.ensureListener(event);
  }

  onInteraction(tag: string, handler: InteractionHandler): void {
    this.interactions.push({ tag, handler });
  }

  timer(name: string, intervalMs: number, tag: string, handler: () => unknown, options: { immediate?: boolean } = {}): void {
    this.clearTimer(name);
    const run = () => guard(tag, handler);
    if (options.immediate) run();
    const timer = setInterval(run, intervalMs).unref();
    this.timers.set(name, { tag, intervalMs, timer });
  }

  clearTimer(name: string): void {
    const entry = this.timers.get(name);
    if (!entry) return;
    clearInterval(entry.timer);
    this.timers.delete(name);
  }

  stopTimers(): void {
    for (const entry of this.timers.values()) clearInterval(entry.timer);
    this.timers.clear();
  }

  attach(client: Client): void {
    if (this.attached) return;
    this.attached = true;
    this.client = client;
    for (const event of this.handlers.keys()) this.ensureListener(event);
    client.on(Events.InteractionCreate, interaction => {
      for (const entry of this.interactions) guard(entry.tag, () => entry.handler(interaction));
    });
  }

  private ensureListener(event: EventName): void {
    if (this.listened.has(event) || !this.client) return;
    this.listened.add(event);
    this.client.on(event as never, ((...args: unknown[]) => {
      const bindings = this.handlers.get(event);
      if (!bindings) return;
      for (const binding of [...bindings]) {
        if (binding.once && binding.fired) continue;
        if (binding.once) {
          binding.fired = true;
          const index = bindings.indexOf(binding);
          if (index !== -1) bindings.splice(index, 1);
        }
        guard(binding.tag, () => binding.handler(...args));
      }
    }) as never);
  }
}

export const runtime = new BotRuntime();
