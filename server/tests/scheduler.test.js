const { test } = require("node:test");
const assert = require("node:assert/strict");
const Job = require("../models/ScheduledMessage");
const messages = require("../services/messageService");
const publisher = require("../realtime/messagePublisher");
const { deliverNext } = require("../services/scheduler");

test("a reclaimed job retries with its original key and avoids duplicate broadcasts", async (t) => {
  const job = { _id: "abc", attempts: 3, sender: "sender", conversation: "thread", body: "test", lease: new Date() };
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

test("timer requires authorization and retries transient failures with the same message key", async t => {
  const { runScheduled } = require("../services/scheduler");
  process.env.SCHEDULER_SECRET = "x".repeat(32);
  const job = { _id: "xyz", attempts: 1, sender: "s", conversation: "c", lease: new Date(), body: "hello" };
  const jobs = [job, null, { ...job, attempts: 2 }, null];
  t.mock.method(Job, "findOneAndUpdate", async () => jobs.shift());
  const finish = t.mock.method(Job, "updateOne", async () => ({}));
  const send = t.mock.method(messages, "sendMessage", async () => {
    if (jobs.length === 3) throw new Error("temporary");
    return { message: { createdAt: new Date() } };
  });
  const codes = [];
  const res = { sendStatus: code => codes.push(code) };
  await runScheduled({ get: () => "" }, res);
  assert.equal(jobs.length, 4);
  const req = { get: () => "Bearer " + process.env.SCHEDULER_SECRET };
  await runScheduled(req, res);
  assert.equal(finish.mock.callCount(), 0);
  await runScheduled(req, res);
  assert.deepEqual(codes, [403, 204, 204]);
  assert.equal(finish.mock.calls[0].arguments[1].$set.status, "sent");
  assert.deepEqual(send.mock.calls.map(c => c.arguments[2].clientMessageId), ["scheduled-xyz", "scheduled-xyz"]);
});
