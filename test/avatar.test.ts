import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const ffmpegAvailable = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
const animatedGif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");

test("avatarCache превращает анимированный GIF в PNG первого кадра", async t => {
  if (!ffmpegAvailable) {
    t.skip("ffmpeg недоступен");
    return;
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(animatedGif, { headers: { "content-type": "image/gif" } });
  try {
    const { avatarCache } = await import("../src/lib/discord-avatar.ts");
    const result = await avatarCache.get("https://cdn.discordapp.com/avatars/1/a_animated.gif?size=256");
    assert.ok(result);
    assert.equal(result.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
