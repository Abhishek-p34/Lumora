const { test } = require("node:test");
const assert = require("node:assert/strict");
const Job = require("../models/ScheduledMessage");
const messages = require("../services/messageService");
const publisher = require("../realtime/messagePublisher");
const { deliverNext } = require("../services/scheduler");

test("a reclaimed job retries with its original key and avoids duplicate broadcasts", async (t) => {
  const job = { _id: "abc", sender: "sender", conversation: "thread", body: "test", lease: new Date() };
  const claim = t.mock.method(Job, "findOneAndUpdate", async () => job);
  const finish = t.mock.method(Job, "updateOne", async () => ({}));
  const publish = t.mock.method(publisher, "publishPersistedMessage", async () => {});
  let attempts = 0;
  const send = t.mock.method(messages, "sendMessage", async () => {
    if (!attempts++) throw new Error("temporary failure");
    return { message: { createdAt: new Date() }, duplicate: attempts === 3 };
  });
  await deliverNext();
  await deliverNext();
  await deliverNext();
  const filters = claim.mock.calls[0].arguments[0].$or;
  assert.ok(filters[0].due.$lte instanceof Date);
  assert.ok(filters[1].lease.$lte instanceof Date);
  assert.deepEqual(finish.mock.calls.map((call) => call.arguments[1].$set.status), ["failed", "sent", "sent"]);
  assert.equal(new Set(send.mock.calls.map((call) => call.arguments[2].clientMessageId)).size, 1);
  assert.equal(publish.mock.callCount(), 1);
});
