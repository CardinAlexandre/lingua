const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load");

test("la clé est enregistrée sur l'appareil, jamais synchronisée", async () => {
  const { linguaSetApiKey, linguaGetApiKey, chrome } = load(["api-key.js"]);
  await linguaSetApiKey("cle-test");
  assert.equal(await linguaGetApiKey(), "cle-test");
  assert.deepEqual(chrome.storage.sync.data, {});
});

test("une clé synchronisée par une ancienne version est déplacée", async () => {
  const { linguaGetApiKey, chrome } = load(["api-key.js"], { sync: { groqApiKey: "ancienne", liveTranslate: false } });
  assert.equal(await linguaGetApiKey(), "ancienne");
  assert.equal(chrome.storage.local.data.groqApiKey, "ancienne");
  assert.deepEqual(chrome.storage.sync.data, { liveTranslate: false });
});

test("sans clé, renvoie null", async () => {
  assert.equal(await load(["api-key.js"]).linguaGetApiKey(), null);
});

test("la réinitialisation efface la clé partout", async () => {
  const { linguaClearApiKey, chrome } = load(["api-key.js"], { local: { groqApiKey: "a" }, sync: { groqApiKey: "b" } });
  await linguaClearApiKey();
  assert.deepEqual([chrome.storage.local.data, chrome.storage.sync.data], [{}, {}]);
});
