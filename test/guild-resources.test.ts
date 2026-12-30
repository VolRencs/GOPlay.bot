import assert from "node:assert/strict";
import { test } from "node:test";
import { withToken } from "./helpers.ts";

process.env.DISCORD_TOKEN = "test-token";
process.env.DISCORD_CLIENT_ID = "bot-user";

const { CHANNEL_TYPES, createGuildResourceValidator, loadGuildResourceSnapshot, assignableGuildRoles, validateSnapshot } = await import("../src/lib/guild-resources.ts");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const channels = [
  { id: "c-text", name: "general", type: 0, position: 1 },
  { id: "c-voice", name: "voice", type: 2, position: 2 },
  { id: "c-category", name: "category", type: 4, position: 0 },
];
const roles = [
  { id: "r-everyone", name: "@everyone", managed: false, position: 0 },
  { id: "r-bot", name: "Bot", managed: false, position: 10 },
  { id: "r-low", name: "Low", managed: false, position: 1 },
  { id: "r-high", name: "High", managed: false, position: 20 },
];

const fetcher = async (path: string): Promise<Response> => {
  if (path === "/guilds/g1/channels") return json(channels);
  if (path === "/guilds/g1/roles") return json(roles);
  if (path === "/guilds/g1/members/bot-user") return json({ roles: ["r-bot"] });
  if (path === "/guilds/g2/channels") return new Response(null, { status: 500 });
  return new Response(null, { status: 404 });
};

const validator = createGuildResourceValidator(fetcher);

test("snapshot загружается и assignable-роли считаются от роли бота", async () => {
  const snapshot = await loadGuildResourceSnapshot("g1", fetcher);
  assert.equal(snapshot.channels.length, 3);
  assert.equal(snapshot.roles.length, 4);
  assert.deepEqual([...snapshot.botRoleIds!], ["r-bot"]);
  assert.deepEqual(assignableGuildRoles(snapshot)!.map(role => role.id), ["r-everyone", "r-low"]);
  assert.deepEqual(validateSnapshot(snapshot, "g1", { channels: { ids: ["c-text"], types: [0] } }), { ok: true });
});

test("чужой или неверный по типу канал отклоняется", async () => {
  const missing = await validator.validate("g1", { channels: { ids: ["c-missing"] } });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.status, 400);
  const wrongType = await validator.validate("g1", { channels: { ids: ["c-voice"], types: [0, 5] } });
  assert.equal(wrongType.ok, false);
  if (!wrongType.ok) assert.match(wrongType.error, /неподходящего типа/i);
});

test("роли проверяются на владение, @everyone и иерархию", async () => {
  assert.deepEqual(await validator.validate("g1", { roles: { ids: ["r-low"] } }), { ok: true });
  const everyone = await validator.validate("g1", { roles: { ids: ["r-everyone"] } });
  assert.equal(everyone.ok, false);
  const high = await validator.validate("g1", { roles: { ids: ["r-high"], assignable: true } });
  assert.equal(high.ok, false);
  if (!high.ok) assert.match(high.error, /выше роли бота/i);
  const foreign = await validator.validate("g1", { roles: { ids: ["r-foreign"] } });
  assert.equal(foreign.ok, false);
});

test("недоступный Discord даёт 502, отсутствие токена — 503", async () => {
  const unavailable = await validator.validate("g2", { channels: { ids: ["c-text"] } });
  assert.equal(unavailable.ok, false);
  if (!unavailable.ok) assert.equal(unavailable.status, 502);

  await withToken("", async () => {
    const noToken = await validator.validate("g1", { channels: { ids: ["c-text"] } });
    assert.equal(noToken.ok, false);
    if (!noToken.ok) assert.equal(noToken.status, 503);
  });
});

test("пустые и null ID не требуют снапшота и токена", async () => {
  await withToken("", async () => {
    assert.deepEqual(await validator.validate("g1", { channels: { ids: [null, ""] }, roles: { ids: [undefined] } }), { ok: true });
  });
});

test("не-строковые ID отклоняются, а не отбрасываются молча", async () => {
  const channel = await validator.validate("g1", { channels: { ids: [["c-text"]] } });
  assert.equal(channel.ok, false);
  if (!channel.ok) assert.equal(channel.status, 400);

  const role = await validator.validate("g1", { roles: { ids: [{ id: "r-low" }] } });
  assert.equal(role.ok, false);
  if (!role.ok) assert.equal(role.status, 400);
});

test("исключения уровней принимают text, voice и stage, но не category", async () => {
  const allowed = [...CHANNEL_TYPES.text, ...CHANNEL_TYPES.voice];
  assert.deepEqual(await validator.validate("g1", { channels: { ids: ["c-text", "c-voice"], types: allowed } }), { ok: true });
  const stageSnapshot = {
    channels: [...channels, { id: "c-stage", name: "stage", type: 13, position: 3 }],
    roles,
    botRoleIds: new Set(["r-bot"]),
  };
  assert.deepEqual(validateSnapshot(stageSnapshot, "g1", { channels: { ids: ["c-stage"], types: allowed } }), { ok: true });
  const category = await validator.validate("g1", { channels: { ids: ["c-category"], types: allowed } });
  assert.equal(category.ok, false);
  if (!category.ok) assert.match(category.error, /неподходящего типа/i);
});

test("getGuildResourcesView: собирает DTO ресурсов, проверяет токен и мапит ошибки в ApiError", async (t) => {
  const { getGuildResourcesView } = await import("../src/lib/guild-resources.ts");
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("/guilds/g-res/emojis")) return json([{ id: "e1", name: "smile", animated: false }, { id: null, name: "skip", animated: true }]);
    if (url.includes("/guilds/g-res?with_counts=true")) return json({ name: "Server", icon: "icon", approximate_member_count: 42, approximate_presence_count: 7 });
    if (url.includes("/guilds/g-res/channels")) return json(channels);
    if (url.includes("/guilds/g-res/roles")) return json(roles);
    if (url.includes("/guilds/g-res/members/bot-user")) return json({ roles: ["r-bot"] });
    if (url.includes("/guilds/g-bad/")) return new Response(null, { status: 500 });
    return new Response(null, { status: 404 });
  });
  const view = await getGuildResourcesView("g-res");
  assert.deepEqual(view.channels.map(channel => channel.id), ["c-text"]);
  assert.deepEqual(view.voiceChannels.map(channel => channel.id), ["c-voice"]);
  assert.deepEqual(view.categories.map(channel => channel.id), ["c-category"]);
  assert.deepEqual(view.roles.map(role => role.id), ["r-low"]);
  assert.deepEqual(view.emojis, [{ id: "e1", name: "smile", animated: false, value: "<:smile:e1>" }]);
  assert.deepEqual(view.server, { name: "Server", icon: "icon" });
  assert.deepEqual(view.stats, { members: 42, online: 7 });
  await assert.rejects(getGuildResourcesView("g-bad"), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 502);
  await withToken("", async () => {
    await assert.rejects(getGuildResourcesView("g-res"), (error: unknown) => error instanceof Error && error.name === "ApiError" && "status" in error && error.status === 503);
  });
});
