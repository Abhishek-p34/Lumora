const test = require("node:test");
const assert = require("node:assert/strict");
const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const translationService = require("../services/translationService");
delete process.env.AZURE_TRANSLATOR_KEY;

test("hosted translation auto-detects the source and bypasses localhost", async t => {
  process.env.AZURE_TRANSLATOR_KEY = "mock";
  t.after(() => { delete process.env.AZURE_TRANSLATOR_KEY; });
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(new URL(url).hostname, "api.cognitive.microsofttranslator.com");
    assert.equal(new URL(url).searchParams.has("from"), false);
    assert.equal(options.headers["Ocp-Apim-Subscription-Key"], "mock");
    assert.equal(JSON.parse(options.body)[0].Text, "how are you");
    return { ok: true, json: async () => [{ detectedLanguage: { language: "en" },
      translations: [{ text: "आप कैसे हैं?" }] }] };
  });
  const result = await translationService.translateText({ text: "how are you", targetLanguage: "hi" });
  assert.equal(result.translatedText, "आप कैसे हैं?");
  assert.equal(result.detectedSourceLanguage, "en");
});

const userId = "111111111111111111111111";
const conversationId = "333333333333333333333333";
const messageId = "444444444444444444444444";

test("unreachable local LibreTranslate falls back to local Ollama for a draft", async (t) => {
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push(url);
    if (calls.length === 1) throw new Error("connection refused");
    const request = JSON.parse(options.body);
    assert.equal(request.messages[1].content, "Thank you");
    assert.match(request.messages[0].content, /Hindi/);
    return { ok: true, json: async () => ({ message: { content: "धन्यवाद" } }) };
  });
  const result = await translationService.translateText({ text: "Thank you", targetLanguage: "hi" });
  assert.equal(calls[1], "http://127.0.0.1:11434/api/chat");
  assert.equal(result.provider, "ollama");
  assert.equal(result.translatedText, "धन्यवाद");
});

test("provider HTTP errors map to a gateway failure", async (t) => {
  t.mock.method(global, "fetch", async () => ({ ok: false, status: 503 }));
  await assert.rejects(
    translationService.translateText({ text: "Hello", targetLanguage: "hi" }),
    { status: 502 }
  );
});

test("translation language validation supports independent directions", () => {
  assert.deepEqual(translationService.validateLanguages("auto", "en"), { source: "auto", target: "en" });
  assert.deepEqual(translationService.validateLanguages("hi", "en"), { source: "hi", target: "en" });
  assert.deepEqual(translationService.validateLanguages("mr", "hi"), { source: "mr", target: "hi" });
  assert.throws(() => translationService.validateLanguages("es", "en"), { status: 400 });
  assert.throws(() => translationService.validateLanguages("xx", "en"), { status: 400 });
  assert.throws(() => translationService.validateLanguages("en", "en"), { status: 400 });
});

test("translation reports missing provider configuration honestly", async () => {
  const originals = { fetch: global.fetch };
  global.fetch = async () => { throw new Error("connection refused"); };
  try {
    await assert.rejects(
      translationService.translateText({ text: "Namaste", sourceLanguage: "hi", targetLanguage: "en" }),
      /service is unavailable/
    );
  } finally {
    global.fetch = originals.fetch;
  }
});

test("translation cache reuses message, source and target results", async () => {
  const originals = { messageFindById: Message.findById, conversationFind: Conversation.findOne, fetch: global.fetch };
  let providerCalls = 0;
  try {
    Message.findById = async () => ({
      _id: messageId,
      conversation: conversationId,
      sender: "222222222222222222222222",
      body: "Hola",
      deletedForEveryoneAt: null,
    });
    Conversation.findOne = async () => ({ _id: conversationId });
    global.fetch = async () => {
      providerCalls += 1;
      return {
        ok: true,
        json: async () => ({
          translatedText: "Hello",
          detectedLanguage: { language: "es" },
        }),
      };
    };

    const first = await translationService.translateMessage(userId, messageId, "auto", "en");
    const second = await translationService.translateMessage(userId, messageId, "auto", "en");
    assert.equal(first.translatedText, "Hello");
    assert.equal(first.cached, false);
    assert.equal(second.cached, true);
    assert.equal(providerCalls, 1);
  } finally {
    Message.findById = originals.messageFindById;
    Conversation.findOne = originals.conversationFind;
    global.fetch = originals.fetch;
  }
});
