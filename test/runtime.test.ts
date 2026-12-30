import assert from "node:assert/strict";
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

test("runtime игнорирует GuildCreate недоступной гильдии", () => {
  const emitter = new EventEmitter();
  const bot = new BotRuntime();
  const calls: string[] = [];
  bot.on("guildCreate", "GUILD", guild => calls.push(`create:${String((guild as { available?: boolean }).available)}`));
  bot.attach(emitter as unknown as Client);
  emitter.emit("guildCreate", { available: false });
  emitter.emit("guildCreate", { available: true });
  assert.deepEqual(calls, ["create:true"]);
});

test("runtime timers запускаются, заменяются и останавливаются", async () => {
  const bot = new BotRuntime();
  let oldRuns = 0;
  let newRuns = 0;
  bot.timer("test", 10, "TIMER", () => { oldRuns++; });
  await delay(35);
  assert.ok(oldRuns > 0);
  bot.timer("test", 10, "TIMER", () => { newRuns++; });
  const oldAtReplace = oldRuns;
  await delay(35);
  assert.ok(newRuns > 0, "новый таймер работает");
  assert.equal(oldRuns, oldAtReplace, "старый таймер остановлен");
  bot.stopTimers();
  const stoppedNew = newRuns;
  const stoppedOld = oldRuns;
  await delay(30);
  assert.equal(newRuns, stoppedNew);
  assert.equal(oldRuns, stoppedOld);
});
