const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { createMessageSocket, userRoom, conversationRoom } = require("../realtime/messageSocket");

test.before((t) => { t.mock.method(require("../models/User"), "exists", async () => true); });
const userId = "111111111111111111111111";
const otherId = "222222222222222222222222";
const conversationId = "333333333333333333333333";

function createHarness(service, publish = async () => {}) {
  const io = {
    use(handler) { this.middleware = handler; },
    on(event, handler) { if (event === "connection") this.connectionHandler = handler; },
  };
  createMessageSocket(io, { messageService: service, publishPersistedMessage: publish });
  const socket = {
    handshake: { auth: {} },
    data: {},
    rooms: new Set(),
    handlers: {},
    async join(room) { this.rooms.add(room); },
    async leave(room) { this.rooms.delete(room); },
    on(event, handler) { this.handlers[event] = handler; },
  };
  return { io, socket };
}

function authenticate(io, socket, token) {
  socket.handshake.auth.token = token;
  return new Promise((resolve) => io.middleware(socket, resolve));
}

function acknowledge(socket, event, payload) {
  return new Promise((resolve) => socket.handlers[event](payload, resolve));
}

test("Socket.IO rejects unauthenticated connections", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-only";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const { io, socket } = createHarness({});
  const error = await authenticate(io, socket, undefined);
  assert.equal(error.message, "Authentication required");
});

test("conversation rooms require participant membership", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-only";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const service = {
    isObjectId: (value) => typeof value === "string" && /^[a-f\d]{24}$/i.test(value),
    requireConversation: async (_id, requestedUserId) => {
      if (requestedUserId !== otherId) throw { status: 404, message: "Conversation not found" };
    },
  };
  const { io, socket } = createHarness(service);
  const token = jwt.sign({ id: userId }, "test-secret-only", { algorithm: "HS256" });
  assert.equal(await authenticate(io, socket, token), undefined);
  io.connectionHandler(socket);

  const result = await acknowledge(socket, "conversation:join", { conversationId });
  assert.deepEqual(result, { success: false, message: "Conversation not found" });
  assert.equal(socket.rooms.has(conversationRoom(conversationId)), false);
  assert.equal(socket.rooms.has(userRoom(userId)), true);
});

test("conversation join and leave acknowledge the room contract", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-only";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const service = {
    isObjectId: (value) => typeof value === "string" && /^[a-f\d]{24}$/i.test(value),
    requireConversation: async () => ({}),
  };
  const { io, socket } = createHarness(service);
  const token = jwt.sign({ id: userId }, "test-secret-only", { algorithm: "HS256" });
  assert.equal(await authenticate(io, socket, token), undefined);
  io.connectionHandler(socket);

  const joined = await acknowledge(socket, "conversation:join", { conversationId });
  assert.deepEqual(joined, { success: true, conversationId });
  assert.equal(socket.rooms.has(conversationRoom(conversationId)), true);

  const left = await acknowledge(socket, "conversation:leave", { conversationId });
  assert.deepEqual(left, { success: true, conversationId });
  assert.equal(socket.rooms.has(conversationRoom(conversationId)), false);

  const invalidLeave = await acknowledge(socket, "conversation:leave", { conversationId: "invalid" });
  assert.deepEqual(invalidLeave, { success: false, message: "Invalid conversation id" });
});

test("message send rejects malformed payloads and reports service errors", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-only";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const service = {
    sendMessage: async () => { throw { status: 403, message: "Not a participant" }; },
  };
  const { io, socket } = createHarness(service);
  const token = jwt.sign({ id: userId }, "test-secret-only", { algorithm: "HS256" });
  assert.equal(await authenticate(io, socket, token), undefined);
  io.connectionHandler(socket);

  assert.deepEqual(await acknowledge(socket, "message:send", { conversationId, body: "hello", extra: true }), {
    success: false,
    message: "Invalid message request",
  });
  assert.deepEqual(await acknowledge(socket, "message:send", { conversationId, body: "hello" }), {
    success: false,
    message: "Not a participant",
    status: 403,
  });
});

test("persisted socket sends are acknowledged and published once; retries stay idempotent", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-only";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const message = { _id: "444444444444444444444444", body: "hello" };
  let sendCount = 0;
  let publishCount = 0;
  const service = {
    isObjectId: (value) => typeof value === "string" && /^[a-f\d]{24}$/i.test(value),
    sendMessage: async (requestedUserId, requestedConversationId, input) => {
      assert.equal(requestedUserId, userId);
      assert.equal(requestedConversationId, conversationId);
      assert.equal(input.clientMessageId, "stable-key");
      sendCount += 1;
      return { message, duplicate: sendCount > 1 };
    },
  };
  const { io, socket } = createHarness(service, async (_id, sentMessage) => {
    assert.equal(sentMessage, message);
    publishCount += 1;
  });
  const token = jwt.sign({ id: userId }, "test-secret-only", { algorithm: "HS256" });
  assert.equal(await authenticate(io, socket, token), undefined);
  io.connectionHandler(socket);

  const payload = { conversationId, body: "hello", clientMessageId: "stable-key" };
  const first = await acknowledge(socket, "message:send", payload);
  const retry = await acknowledge(socket, "message:send", payload);
  assert.deepEqual(first, { success: true, message, duplicate: false });
  assert.deepEqual(retry, { success: true, message, duplicate: true });
  assert.equal(publishCount, 1);
});

test("socket mutations acknowledge persisted results and publish only changed reactions", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-only";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const message = { _id: "444444444444444444444444", conversation: conversationId, body: "updated" };
  const persisted = [];
  const service = {
    editMessage: async (requestedUserId, requestedMessageId, body) => {
      persisted.push(["edit", requestedUserId, requestedMessageId, body]);
      return message;
    },
    deleteMessage: async (requestedUserId, requestedMessageId) => {
      persisted.push(["delete", requestedUserId, requestedMessageId]);
      return message;
    },
    addReaction: async (requestedUserId, requestedMessageId, emoji) => {
      persisted.push(["add", requestedUserId, requestedMessageId, emoji]);
      return { message, changed: persisted.filter(([kind]) => kind === "add").length === 1 };
    },
    removeReaction: async (requestedUserId, requestedMessageId, emoji) => {
      persisted.push(["remove", requestedUserId, requestedMessageId, emoji]);
      return { message, changed: true };
    },
  };
  const published = [];
  const { io, socket } = createHarness(service, undefined);
  createMessageSocket(io, {
    messageService: service,
    publishMessageMutation: async (...args) => { published.push(args); },
  });
  const token = jwt.sign({ id: userId }, "test-secret-only", { algorithm: "HS256" });
  assert.equal(await authenticate(io, socket, token), undefined);
  io.connectionHandler(socket);

  const messageId = message._id;
  assert.deepEqual(await acknowledge(socket, "message:edit", { messageId, body: "updated" }), { success: true, message });
  assert.deepEqual(await acknowledge(socket, "message:delete", { messageId }), { success: true, message });
  assert.deepEqual(await acknowledge(socket, "message:reaction:add", { messageId, emoji: "👍" }), { success: true, message, changed: true });
  assert.deepEqual(await acknowledge(socket, "message:reaction:add", { messageId, emoji: "👍" }), { success: true, message, changed: false });
  assert.deepEqual(await acknowledge(socket, "message:reaction:remove", { messageId, emoji: "👍" }), { success: true, message, changed: true });

  assert.deepEqual(persisted.map(([kind]) => kind), ["edit", "delete", "add", "add", "remove"]);
  assert.equal(persisted.every(([, requestedUserId]) => requestedUserId === userId), true);
  assert.deepEqual(published.map(([, , options]) => options?.deleted === true ? "deleted" : "updated"), ["updated", "deleted", "updated", "updated"]);
});
