import { strict as assert } from "node:assert";
import { test } from "node:test";
import { useTempDb } from "./helpers.ts";

useTempDb("goplay-settings-cache-");

const { db, withTransaction } = await import("../src/db/database.ts");
const { createGuildSettingsCache } = await import("../src/lib/settings-cache.ts");
const { bumpSettingsVersion } = await import("../src/lib/settings-version.ts");

test("guild settings cache invalidates after a settings version bump", () => {
  db.prepare("INSERT INTO guilds(id,name) VALUES('g1','G')").run();
  let loads = 0;
  let value = "first";
  const cache = createGuildSettingsCache(() => {
    loads++;
    return value;
  });

  assert.equal(cache.get("g1"), "first");
  assert.equal(cache.get("g1"), "first");
  assert.equal(loads, 1);

  value = "second";
  bumpSettingsVersion("g1");
  assert.equal(cache.get("g1"), "second");
  assert.equal(loads, 2);

  cache.deleteGuild("g1");
  assert.equal(cache.get("g1"), "second");
  assert.equal(loads, 3);
});

test("rolled-back settings write does not poison the version cache", () => {
  db.prepare("INSERT INTO guilds(id,name) VALUES('g2','G')").run();
  let value = "before";
  const cache = createGuildSettingsCache(() => value);
  assert.equal(cache.get("g2"), "before");

  assert.throws(() => withTransaction(() => {
    value = "rolled-back";
    bumpSettingsVersion("g2");
    throw new Error("audit failed");
  }), /audit failed/);

  assert.equal(cache.get("g2"), "before");
});
