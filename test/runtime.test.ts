import { strict as assert } from "node:assert";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { Client } from "discord.js";

const { BotRuntime } = await import("../src/bot/runtime/registry.ts");

test("runtime orders handlers, supports once and late registration", () => {
  const emitter = new EventEmitter();
  const client = emitter as unknown as Client;
  const bot = new BotRuntime();
  const calls: string[] = [];
  bot.on("messageCreate", "late", () => calls.push("late"));
  bot.on("messageCreate", "second", () => calls.push("second"), { order: 2 });
  bot.on("messageCreate", "first", () => calls.push("first"), { order: 1 });
  bot.on("messageCreate", "once", () => calls.push("once"), { once: true });
  bot.attach(client);
  bot.on("messageCreate", "after-attach", () => calls.push("after-attach"));

  emitter.emit("messageCreate", {}, {});
  assert.deepEqual(calls, ["late", "once", "after-attach", "first", "second"]);
  emitter.emit("messageCreate", {}, {});
  assert.deepEqual(calls, ["late", "once", "after-attach", "first", "second", "late", "after-attach", "first", "second"]);
});

test("runtime interaction dispatcher sees handlers registered after attach", () => {
  const emitter = new EventEmitter();
  const bot = new BotRuntime();
  const calls: string[] = [];
  bot.attach(emitter as unknown as Client);
  bot.onInteraction("late", () => calls.push("hit"));
  emitter.emit("interactionCreate", {});
  assert.deepEqual(calls, ["hit"]);
});

test("runtime stop отключает обработчики событий и игнорирует GuildDelete недоступной гильдии", () => {
  const emitter = new EventEmitter();
  const bot = new BotRuntime();
  const calls: string[] = [];
  bot.on("guildDelete", "GUILD", guild => calls.push(`delete:${String((guild as { available?: boolean }).available)}`));
  bot.attach(emitter as unknown as Client);
  emitter.emit("guildDelete", { available: false });
  emitter.emit("guildDelete", { available: true });
  assert.deepEqual(calls, ["delete:true"]);
  bot.stop();
  emitter.emit("guildDelete", { available: true });
  assert.equal(calls.length, 1);
});

test("runtime timers запускаются, заменяются и останавливаются", async () => {
  const bot = new BotRuntime();
  let count = 0;
  bot.timer("test", 5, "TIMER", () => { count++; });
  await delay(25);
  assert.ok(count > 0);
  bot.timer("test", 5, "TIMER", () => { count += 10; });
  await delay(25);
  const afterReplace = count;
  assert.ok(afterReplace > 0);
  bot.stopTimers();
  const stopped = count;
  await delay(25);
  assert.equal(count, stopped);
});
