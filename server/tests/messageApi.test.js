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

test("retrying an existing message repairs a stale conversation summary", async (t) => {
  const originalFind = Conversation.findOne;
  const originalUpdate = Conversation.updateOne;
  const originalMessageFind = Message.findOne;
  const originalCreate = Message.create;
  t.after(() => {
    Conversation.findOne = originalFind;
    Conversation.updateOne = originalUpdate;
    Message.findOne = originalMessageFind;
    Message.create = originalCreate;
  });
  Conversation.findOne = async () => ({ _id: conversationId });
  const existing = {
    _id: messageId,
    conversation: conversationId,
    body: "hello",
    createdAt: new Date("2026-01-02T00:00:00Z"),
    populate: async () => existing,
  };
  Message.findOne = async () => existing;
  Message.create = async () => { throw new Error("duplicate retry created a message"); };
  let summaryUpdate;
  Conversation.updateOne = async (...args) => { summaryUpdate = args; return { matchedCount: 1 }; };
  const result = await messageService.sendMessage(userId, conversationId, { body: "hello", clientMessageId: "retry-1" });
  assert.equal(result.duplicate, true);
  assert.equal(result.message, existing);
  assert.equal(summaryUpdate[0]._id, conversationId);
  assert.deepEqual(summaryUpdate[1].$set, { lastMessage: messageId, lastMessageAt: existing.createdAt });
});

test("summary update failure can be repaired by retrying without creating a duplicate", async (t) => {
  const originals = {
    conversationFind: Conversation.findOne,
    conversationUpdate: Conversation.updateOne,
    messageFind: Message.findOne,
    messageCreate: Message.create,
  };
  t.after(() => {
    Conversation.findOne = originals.conversationFind;
    Conversation.updateOne = originals.conversationUpdate;
    Message.findOne = originals.messageFind;
    Message.create = originals.messageCreate;
  });
  const message = {
    _id: messageId,
    conversation: conversationId,
    body: "retry me",
    createdAt: new Date("2026-02-01T00:00:00Z"),
    populate: async () => message,
  };
  let messageLookupCount = 0;
  let createCount = 0;
  let summaryUpdateCount = 0;
  Conversation.findOne = async () => ({ _id: conversationId });
  Message.findOne = async () => (++messageLookupCount === 1 ? null : message);
  Message.create = async () => { createCount += 1; return message; };
  Conversation.updateOne = async () => {
    summaryUpdateCount += 1;
    if (summaryUpdateCount === 1) throw new Error("temporary summary write failure");
    return { matchedCount: 1 };
  };

  await assert.rejects(
    messageService.sendMessage(userId, conversationId, { body: "retry me", clientMessageId: "retry-after-failure" }),
    /temporary summary write failure/
  );
  const retry = await messageService.sendMessage(userId, conversationId, { body: "retry me", clientMessageId: "retry-after-failure" });
  assert.equal(retry.duplicate, true);
  assert.equal(createCount, 1);
  assert.equal(summaryUpdateCount, 2);
});

test("normal message creation updates the conversation summary", async (t) => {
  const originals = {
    conversationFind: Conversation.findOne,
    conversationUpdate: Conversation.updateOne,
    messageFind: Message.findOne,
    messageCreate: Message.create,
  };
  t.after(() => {
    Conversation.findOne = originals.conversationFind;
    Conversation.updateOne = originals.conversationUpdate;
    Message.findOne = originals.messageFind;
    Message.create = originals.messageCreate;
  });
  const message = {
    _id: messageId,
    conversation: conversationId,
    body: "normal send",
    createdAt: new Date("2026-02-02T00:00:00Z"),
    populate: async () => message,
  };
  let createCount = 0;
  let summaryUpdate;
  Conversation.findOne = async () => ({ _id: conversationId });
  Message.findOne = async () => null;
  Message.create = async () => { createCount += 1; return message; };
  Conversation.updateOne = async (...args) => { summaryUpdate = args; return { matchedCount: 1 }; };

  const result = await messageService.sendMessage(userId, conversationId, { body: "normal send", clientMessageId: "normal-1" });
  assert.equal(result.duplicate, false);
  assert.equal(result.message, message);
  assert.equal(createCount, 1);
  assert.deepEqual(summaryUpdate[1].$set, { lastMessage: messageId, lastMessageAt: message.createdAt });
});

test("an older message cannot overwrite a newer conversation summary", async (t) => {
  const originals = {
    conversationFind: Conversation.findOne,
    conversationUpdate: Conversation.updateOne,
    messageFind: Message.findOne,
    messageCreate: Message.create,
  };
  t.after(() => {
    Conversation.findOne = originals.conversationFind;
    Conversation.updateOne = originals.conversationUpdate;
    Message.findOne = originals.messageFind;
    Message.create = originals.messageCreate;
  });
  const older = {
    _id: "555555555555555555555555",
    conversation: conversationId,
    body: "older send",
    createdAt: new Date("2026-02-01T00:00:00Z"),
    populate: async () => older,
  };
  const newer = {
    lastMessageAt: new Date("2026-02-02T00:00:00Z"),
    lastMessage: "666666666666666666666666",
  };
  let summaryUpdateFilter;
  Conversation.findOne = async () => ({ _id: conversationId });
  Message.findOne = async () => null;
  Message.create = async () => older;
  Conversation.updateOne = async (filter, update) => {
    summaryUpdateFilter = filter;
    const candidateTime = update.$set.lastMessageAt;
    const sameTime = newer.lastMessageAt.getTime() === candidateTime.getTime();
    const matches = newer.lastMessageAt < candidateTime
      || (sameTime && String(newer.lastMessage) < String(update.$set.lastMessage));
    if (matches) {
      newer.lastMessageAt = candidateTime;
      newer.lastMessage = update.$set.lastMessage;
    }
    return { matchedCount: Number(matches) };
  };

  await messageService.sendMessage(userId, conversationId, { body: "older send", clientMessageId: "older-1" });
  assert.equal(summaryUpdateFilter.$or.some((condition) => condition.lastMessageAt?.$lt), true);
  assert.equal(newer.lastMessageAt.toISOString(), "2026-02-02T00:00:00.000Z");
  assert.equal(newer.lastMessage, "666666666666666666666666");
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

test("reaction service persists add and remove idempotently for conversation participants", async (t) => {
  const originals = { messageFindById: Message.findById, conversationFind: Conversation.findOne, messageUpdate: Message.updateOne };
  t.after(() => {
    Message.findById = originals.messageFindById;
    Conversation.findOne = originals.conversationFind;
    Message.updateOne = originals.messageUpdate;
  });
  const reactions = [];
  const doc = {
    _id: messageId,
    conversation: conversationId,
    sender: otherId,
    deletedForEveryoneAt: null,
    async populate() { return this; },
  };
  Message.findById = async () => { doc.reactions = reactions; return doc; };
  Conversation.findOne = async () => ({ _id: conversationId });
  const updates = [];
  Message.updateOne = async (filter, update) => {
    updates.push({ filter, update });
    if (update.$addToSet) {
      const reaction = update.$addToSet.reactions;
      const exists = reactions.some((entry) => String(entry.user) === String(reaction.user) && entry.emoji === reaction.emoji);
      if (!exists) reactions.push(reaction);
      return { matchedCount: 1, modifiedCount: Number(!exists) };
    }
    const before = reactions.length;
    const target = update.$pull.reactions;
    for (let index = reactions.length - 1; index >= 0; index -= 1) {
      if (String(reactions[index].user) === String(target.user) && reactions[index].emoji === target.emoji) reactions.splice(index, 1);
    }
    return { matchedCount: 1, modifiedCount: Number(before !== reactions.length) };
  };

  const added = await messageService.addReaction(userId, messageId, " 👍 ");
  const duplicate = await messageService.addReaction(userId, messageId, "👍");
  const removed = await messageService.removeReaction(userId, messageId, "👍");
  assert.equal(added.changed, true);
  assert.equal(duplicate.changed, false);
  assert.equal(removed.changed, true);
  assert.deepEqual(reactions, []);
  assert.deepEqual(updates[0].update.$addToSet.reactions, { user: userId, emoji: "👍" });
  assert.deepEqual(updates[2].update.$pull.reactions, { user: userId, emoji: "👍" });
  assert.equal(updates.every(({ filter }) => filter.deletedForEveryoneAt === null), true);
});

test("reaction service enforces participant authorization and rejects deleted messages", async (t) => {
  const originals = { messageFindById: Message.findById, conversationFind: Conversation.findOne };
  t.after(() => {
    Message.findById = originals.messageFindById;
    Conversation.findOne = originals.conversationFind;
  });
  Message.findById = async () => ({ _id: messageId, conversation: conversationId, sender: otherId, deletedForEveryoneAt: null });
  Conversation.findOne = async () => null;
  await assert.rejects(messageService.addReaction(userId, messageId, "👍"), { status: 404 });

  Conversation.findOne = async () => ({ _id: conversationId });
  Message.findById = async () => ({ _id: messageId, conversation: conversationId, sender: otherId, deletedForEveryoneAt: new Date() });
  await assert.rejects(messageService.addReaction(userId, messageId, "👍"), { status: 409 });
});

test("reaction service rejects reacting to your own message", async (t) => {
  const originals = { messageFindById: Message.findById, conversationFind: Conversation.findOne, messageUpdate: Message.updateOne };
  t.after(() => {
    Message.findById = originals.messageFindById;
    Conversation.findOne = originals.conversationFind;
    Message.updateOne = originals.messageUpdate;
  });
  Message.findById = async () => ({ _id: messageId, conversation: conversationId, sender: userId, deletedForEveryoneAt: null });
  Conversation.findOne = async () => ({ _id: conversationId });
  let updateCount = 0;
  Message.updateOne = async () => { updateCount += 1; return { matchedCount: 1, modifiedCount: 1 }; };

  await assert.rejects(messageService.addReaction(userId, messageId, "👍"), { status: 403 });
  assert.equal(updateCount, 0);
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
