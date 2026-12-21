const test = require("node:test");
const assert = require("node:assert/strict");
const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const authenticateToken = require("../middleware/authMiddleware");
const messageService = require("../services/messageService");

const userId = "111111111111111111111111";
const otherId = "222222222222222222222222";
const conversationId = "333333333333333333333333";
const messageId = "444444444444444444444444";

test("rejects malformed ObjectIds and empty message content", async (t) => {
  const originalFind = Conversation.findOne;
  t.after(() => { Conversation.findOne = originalFind; });
  assert.equal(messageService.isObjectId("not-an-id"), false);
  await assert.rejects(messageService.listMessages(userId, "not-an-id"), { status: 400 });
  Conversation.findOne = async () => ({ _id: conversationId });
  await assert.rejects(messageService.sendMessage(userId, conversationId, { body: "  " }), { status: 400 });
});

test("direct conversation keys are stable and unique for either participant order", () => {
  assert.equal(messageService.directKeyFor(userId, otherId), messageService.directKeyFor(otherId, userId));
  const directIndex = Conversation.schema.indexes().find(([keys, options]) => keys.directKey === 1 && options.unique);
  assert.ok(directIndex);
  assert.deepEqual(directIndex[1].partialFilterExpression, { isGroup: false, directKey: { $type: "string" } });
});

test("conversation membership is required before reading messages", async (t) => {
  const original = Conversation.findOne;
  t.after(() => { Conversation.findOne = original; });
  Conversation.findOne = async () => null;
  await assert.rejects(messageService.listMessages(userId, conversationId), { status: 404 });
});

test("retries with the same sender and clientMessageId return the existing message", async (t) => {
  const originalFind = Conversation.findOne;
  const originalMessageFind = Message.findOne;
  const originalCreate = Message.create;
  t.after(() => {
    Conversation.findOne = originalFind;
    Message.findOne = originalMessageFind;
    Message.create = originalCreate;
  });
  Conversation.findOne = async () => ({ _id: conversationId });
  const existing = {
    _id: messageId,
    conversation: conversationId,
    body: "hello",
    populate: async () => existing,
  };
  Message.findOne = async () => existing;
  Message.create = async () => { throw new Error("duplicate retry created a message"); };
  const result = await messageService.sendMessage(userId, conversationId, { body: "hello", clientMessageId: "retry-1" });
  assert.equal(result.duplicate, true);
  assert.equal(result.message, existing);
});

test("message pagination returns chronological messages and a cursor", async (t) => {
  const originalConversationFind = Conversation.findOne;
  const originalMessageFind = Message.find;
  t.after(() => {
    Conversation.findOne = originalConversationFind;
    Message.find = originalMessageFind;
  });
  Conversation.findOne = async () => ({ _id: conversationId });
  const docs = [
    { _id: "777777777777777777777777", createdAt: new Date("2026-01-03T00:00:00Z") },
    { _id: "666666666666666666666666", createdAt: new Date("2026-01-02T00:00:00Z") },
    { _id: "555555555555555555555555", createdAt: new Date("2026-01-01T00:00:00Z") },
  ];
  let requestedLimit;
  Message.find = () => ({
    populate() { return this; },
    sort() { return this; },
    limit(value) { requestedLimit = value; return this; },
    lean: async () => docs,
  });
  const result = await messageService.listMessages(userId, conversationId, { limit: 2 });
  assert.equal(requestedLimit, 3);
  assert.deepEqual(result.messages.map((item) => item._id), [docs[1]._id, docs[0]._id]);
  assert.equal(result.nextBefore, docs[1]._id);
});

test("message edits and deletion are restricted to the sender", async (t) => {
  const originalMessageFind = Message.findById;
  const originalConversationFind = Conversation.findOne;
  t.after(() => {
    Message.findById = originalMessageFind;
    Conversation.findOne = originalConversationFind;
  });
  const doc = { _id: messageId, conversation: conversationId, sender: otherId, save: async () => {}, populate: async () => {} };
  Message.findById = async () => doc;
  Conversation.findOne = async () => ({ _id: conversationId });
  await assert.rejects(messageService.editMessage(userId, messageId, "changed"), { status: 403 });
  await assert.rejects(messageService.deleteMessage(userId, messageId), { status: 403 });
});

test("authentication middleware rejects requests without a JWT", () => {
  const req = { get: () => "" };
  const result = { statusCode: null, body: null };
  const res = {
    status(statusCode) { result.statusCode = statusCode; return this; },
    json(body) { result.body = body; return this; },
  };
  let continued = false;
  authenticateToken(req, res, () => { continued = true; });
  assert.equal(result.statusCode, 401);
  assert.deepEqual(result.body, { success: false, message: "Authentication required" });
  assert.equal(continued, false);
});
