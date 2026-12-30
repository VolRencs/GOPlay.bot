import { test } from "node:test";
import assert from "node:assert/strict";
import { asEmbedFields, EMBED_LIMITS, embedCharacterCount, embedFormFromDraft, embedFormFromItem, embedFormPayload, embedPayloadAssets, fitEmbed, normalizeEmbedContent, toDiscordEmbed } from "../src/contracts/embeds.ts";

test("normalizeEmbedContent normalizes object media and drops empty values", () => {
  const { content, halfFilled } = normalizeEmbedContent({
    title: "  Заголовок  ",
    description: "",
    footer: { text: "  Футер  " },
    thumbnail: { url: " https://example.com/t.png " },
    image: { url: " https://example.com/i.png " },
    author: { name: " Автор ", url: " https://example.com", iconUrl: " https://example.com/a.png " },
    color: 123,
  });
  assert.equal(halfFilled, false);
  assert.equal(content.title, "Заголовок");
  assert.equal(content.description, undefined);
  assert.deepEqual(content.footer, { text: "Футер" });
  assert.deepEqual(content.thumbnail, { url: "https://example.com/t.png" });
  assert.deepEqual(content.image, { url: "https://example.com/i.png" });
  assert.deepEqual(content.author, { name: "Автор", url: "https://example.com", iconUrl: "https://example.com/a.png" });
  assert.equal(content.color, 123);
});

test("normalizeEmbedContent limits fields and reports half-filled ones", () => {
  const fields = Array.from({ length: EMBED_LIMITS.fields - 1 }, (_, index) => ({
    name: `Поле ${index}`,
    value: "x".repeat(EMBED_LIMITS.fieldValue + 10),
    inline: true,
  }));
  const { content, halfFilled } = normalizeEmbedContent({
    fields: [...fields, { name: "Только имя", value: "" }],
  });
  assert.equal(halfFilled, true);
  assert.equal(content.fields?.length, EMBED_LIMITS.fields - 1);
  assert.equal(content.fields?.[0]?.value.length, EMBED_LIMITS.fieldValue);
});

test("embedCharacterCount includes title, description, fields, footer and author", () => {
  const count = embedCharacterCount({
    title: "123",
    description: "12345",
    footer: { text: "12" },
    author: { name: "1234" },
    fields: [{ name: "12", value: "123" }],
  });
  assert.equal(count, 3 + 5 + 2 + 4 + 5);
});

test("toDiscordEmbed maps author iconUrl to icon_url and normalizes fields", () => {
  const embed = toDiscordEmbed({
    title: "T",
    author: { name: "A", url: "https://example.com", iconUrl: "https://example.com/a.png" },
    image: { url: "https://example.com/i.png" },
    thumbnail: { url: "https://example.com/t.png" },
    fields: [{ name: "N", value: "V" }],
  });
  assert.deepEqual(embed.author, { name: "A", url: "https://example.com", icon_url: "https://example.com/a.png" });
  assert.deepEqual(embed.image, { url: "https://example.com/i.png" });
  assert.deepEqual(embed.thumbnail, { url: "https://example.com/t.png" });
  assert.deepEqual(embed.fields, [{ name: "N", value: "V", inline: false }]);
});

test("fitEmbed trims user fields and text to the Discord limit", () => {
  const content = {
    title: "t".repeat(256),
    description: "x".repeat(4096),
    footer: { text: "f".repeat(2048) },
    author: { name: "a".repeat(256) },
    fields: [{ name: "user", value: "y".repeat(200) }, { name: "generated", value: "z" }],
  };
  const trimmed = fitEmbed(content, 1);
  assert.deepEqual(trimmed.fields, [{ name: "generated", value: "z" }]);
  assert.ok(embedCharacterCount(trimmed) <= EMBED_LIMITS.total);
});

test("normalizeEmbedContent rejects colors outside the Discord range", () => {
  assert.equal(normalizeEmbedContent({ color: -1 }).content.color, undefined);
  assert.equal(normalizeEmbedContent({ color: 0x1000000 }).content.color, undefined);
  assert.equal(normalizeEmbedContent({ color: 0xffffff }).content.color, 0xffffff);
});

test("embed form model: item → payload → draft roundtrip", () => {
  const form = embedFormFromItem({
    id: 5,
    name: "Template",
    mode: "embed",
    channelId: "123456789012345",
    messageId: "123456789012346",
    payload: { title: "T", description: "D", color: 123, footer: { text: "F" }, author: { name: "A", url: "https://example.com", iconUrl: "/a.png" }, fields: [{ name: "N", value: "V", inline: true }], image: { url: "/i.png" }, thumbnail: { url: "/t.png" } },
  });
  assert.equal(form.id, 5);
  assert.equal(form.published, true);
  assert.equal(form.title, "T");
  assert.equal(form.color, "#00007b");
  const payload = embedFormPayload(form);
  assert.deepEqual(payload.author, { name: "A", url: "https://example.com", iconUrl: "/a.png" });
  assert.deepEqual(embedPayloadAssets(payload), { image: "/i.png", thumbnail: "/t.png", authorIcon: "/a.png" });
  const restored = embedFormFromDraft({ id: 5, published: true, name: "Template", title: "T", fields: [{ name: "N", value: "V" }] });
  assert.equal(restored?.pendingId, 5);
  assert.equal(restored?.form.title, "T");
  assert.deepEqual(restored?.form.fields, [{ name: "N", value: "V", inline: false }]);
  assert.equal(embedFormFromDraft({}), null);
  assert.deepEqual(asEmbedFields("bad"), []);
});
