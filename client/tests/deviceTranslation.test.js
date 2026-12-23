import test from "node:test";
import assert from "node:assert/strict";
import { translateOnDevice } from "../src/services/deviceTranslation.js";

test("English draft to Hindi uses the browser and releases its model", async t => {
  t.after(() => { delete globalThis.Translator; });
  let released = false;
  globalThis.Translator = {
    availability: async ({ sourceLanguage, targetLanguage }) =>
      sourceLanguage === "en" && targetLanguage === "hi" ? "available" : "unavailable",
    create: async () => ({
      translate: async text => text === "how are you" ? "आप कैसे हैं?" : "",
      destroy: () => { released = true; },
    }),
  };
  const result = await translateOnDevice("how are you", "auto", "hi");
  assert.equal(result.translatedText, "आप कैसे हैं?");
  assert.ok(released);
  assert.equal(await translateOnDevice("how are you", "auto", "mr"), null);
});
