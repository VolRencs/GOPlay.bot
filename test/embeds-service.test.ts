import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedGuilds, useTempDb } from "./helpers.ts";

useTempDb("goplay-embeds-service-");
const uploadsRoot = await mkdtemp(join(tmpdir(), "goplay-embeds-uploads-"));
process.env.UPLOADS_ROOT = uploadsRoot;
after(() => rm(uploadsRoot, { recursive: true, force: true }));
const { db } = await import("../src/db/database.ts");
const { saveEmbed } = await import("../src/lib/embeds.ts");
const { embedUploadPrefix, embedUploadsDir } = await import("../src/lib/uploads.ts");

const guildId = "900000000000000001";
const filename = "saved-image.png";
const uploadDir = embedUploadsDir(guildId);
await seedGuilds([guildId]);
await mkdir(uploadDir, { recursive: true });
await writeFile(join(uploadDir, filename), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));


test("saveOnly сохраняет публичный URL изображения, а не attachment://", async () => {
  const imageUrl = `${embedUploadPrefix(guildId)}${filename}`;
  const result = await saveEmbed(guildId, { id: "actor", name: "Модератор" }, null, {
    name: "Шаблон с картинкой",
    saveOnly: true,
    payload: { title: "Заголовок", image: { url: imageUrl } },
  });
  assert.equal(result.ok, true);
  const row = db.prepare("SELECT payload_json FROM embeds WHERE guild_id=?").get(guildId) as { payload_json: string };
  assert.match(row.payload_json, new RegExp(imageUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(row.payload_json, /attachment:\/\//);
});
