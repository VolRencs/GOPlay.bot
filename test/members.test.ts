import { test } from "node:test";
import assert from "node:assert/strict";
import type { GuildMember } from "discord.js";
import { cachedMemberRoles, memberRoleDiff, roleDiffFromAudit } from "../src/bot/utils/members.ts";

test("memberRoleDiff: empty old cache yields all new roles except guild", () => {
  const { added, removed } = memberRoleDiff([], ["r1", "r2", "guild"], "guild");
  assert.deepStrictEqual(added, ["r1", "r2"]);
  assert.deepStrictEqual(removed, []);
});

test("memberRoleDiff: detects added and removed roles", () => {
  const { added, removed } = memberRoleDiff(["r1", "r2"], ["r2", "r3"], "guild");
  assert.deepStrictEqual(added, ["r3"]);
  assert.deepStrictEqual(removed, ["r1"]);
});

test("memberRoleDiff: no changes", () => {
  const { added, removed } = memberRoleDiff(["r1"], ["r1"], "guild");
  assert.deepStrictEqual(added, []);
  assert.deepStrictEqual(removed, []);
});

test("cachedMemberRoles: null and partial member mean unknown old roles", () => {
  assert.equal(cachedMemberRoles(null), null);
  assert.equal(cachedMemberRoles(undefined), null);
  const partial = { partial: true, roles: { cache: new Map([["r1", {}]]) } } as unknown as GuildMember;
  assert.equal(cachedMemberRoles(partial), null, "partial oldMember нельзя использовать для diff");
});

test("cachedMemberRoles: full member returns role ids", () => {
  const full = { partial: false, roles: { cache: new Map([["r1", {}], ["guild", {}]]) } } as unknown as GuildMember;
  assert.deepStrictEqual(cachedMemberRoles(full), ["r1", "guild"]);
});

test("roleDiffFromAudit: extracts added and removed roles from audit changes", () => {
  const changes = [
    { key: "$add", new: [{ id: "r1" }, "r2"] },
    { key: "$remove", new: [{ id: "r3" }, { id: "guild" }] },
    { key: "nick", old: "a", new: "b" },
  ];
  assert.deepStrictEqual(roleDiffFromAudit(changes, "guild"), { added: ["r1", "r2"], removed: ["r3"] });
});

test("roleDiffFromAudit: deduplicates and ignores junk", () => {
  const changes = [
    { key: "$add", new: [{ id: "r1" }, { id: "r1" }, { id: 5 }, null] },
    { key: "$remove" },
  ];
  assert.deepStrictEqual(roleDiffFromAudit(changes, "guild"), { added: ["r1"], removed: [] });
});
