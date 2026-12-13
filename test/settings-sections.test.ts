import { strict as assert } from "node:assert";
import { test } from "node:test";
import { useTempDb } from "./helpers.ts";

useTempDb("goplay-settings-sections-");

const { SETTINGS_ENDPOINTS } = await import("../src/contracts/dashboard.ts");
const { SETTINGS_SECTIONS } = await import("../src/settings/index.ts");

test("реестр настроек покрывает все endpoint-ключи и совпадает по ключам", () => {
  assert.deepEqual(Object.keys(SETTINGS_SECTIONS).sort(), Object.keys(SETTINGS_ENDPOINTS).sort());
  for (const [key, section] of Object.entries(SETTINGS_SECTIONS)) {
    assert.equal(section.key, key);
    assert.equal(section.key, SETTINGS_ENDPOINTS[key as keyof typeof SETTINGS_ENDPOINTS]);
  }
});
