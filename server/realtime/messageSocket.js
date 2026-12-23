const authenticateToken = require("../middleware/authMiddleware");
const messageService = require("../services/messageService");
const { publishPersistedMessage, publishMessageMutation } = require("./messagePublisher");

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const userRoom = (userId) => `user:${userId}`;
const conversationRoom = (conversationId) => `conversation:${conversationId}`;

function createMessageSocket(io, dependencies = {}) {
  const service = dependencies.messageService || messageService;
  const publish = dependencies.publishPersistedMessage || publishPersistedMessage;
  const publishMutation = dependencies.publishMessageMutation || publishMessageMutation;

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== "string" || !token) return next(new Error("Authentication required"));
      socket.data.auth = await authenticateToken.verifyToken(token);
      return next();
    } catch (error) {
      return next(new Error(error.message === "Authentication service is unavailable"
        ? error.message
        : "Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.data.auth.userId;
    socket.join(userRoom(userId));

    socket.on("conversation:join", async (payload, acknowledge = () => {}) => {
      try {
        const conversationId = payload?.conversationId;
        if (!service.isObjectId(conversationId)) throw { status: 400, message: "Invalid conversation id" };
        await service.requireConversation(conversationId, userId);
        await socket.join(conversationRoom(conversationId));
        acknowledge({ success: true, conversationId });
      } catch (error) {
        acknowledge({ success: false, message: error?.status ? error.message : "Could not join conversation" });
      }
    });

    socket.on("conversation:leave", async (payload, acknowledge = () => {}) => {
      const conversationId = payload?.conversationId;
      if (!service.isObjectId(conversationId)) {
        acknowledge({ success: false, message: "Invalid conversation id" });
        return;
      }
      await socket.leave(conversationRoom(conversationId));
      acknowledge({ success: true, conversationId });
    });

    socket.on("message:send", async (payload, acknowledge = () => {}) => {
      if (!isPlainObject(payload)
        || Object.keys(payload).some((key) => !["conversationId", "body", "clientMessageId", "replyTo"].includes(key))) {
        acknowledge({ success: false, message: "Invalid message request" });
        return;
      }
      try {
        const result = await service.sendMessage(userId, payload.conversationId, {
          body: payload.body,
          clientMessageId: payload.clientMessageId,
          replyTo: payload.replyTo,
        });
        if (!result.duplicate) await publish(payload.conversationId, result.message);
        acknowledge({ success: true, ...result });
      } catch (error) {
        acknowledge({
          success: false,
          message: error?.status ? error.message : "Could not send message",
          ...(error?.status ? { status: error.status } : {}),
        });
      }
    });

    socket.on("message:edit", async (payload, acknowledge = () => {}) => {
      if (!isPlainObject(payload) || Object.keys(payload).some((key) => !["messageId", "body"].includes(key))) {
        acknowledge({ success: false, message: "Invalid message edit request" });
        return;
      }
      try {
        const message = await service.editMessage(userId, payload.messageId, payload.body);
        await publishMutation(String(message.conversation), message);
        acknowledge({ success: true, message });
      } catch (error) {
        acknowledge({ success: false, message: error?.status ? error.message : "Could not edit message", ...(error?.status ? { status: error.status } : {}) });
      }
    });

    socket.on("message:delete", async (payload, acknowledge = () => {}) => {
      if (!isPlainObject(payload) || Object.keys(payload).some((key) => key !== "messageId")) {
        acknowledge({ success: false, message: "Invalid message delete request" });
        return;
      }
      try {
        const message = await service.deleteMessage(userId, payload.messageId);
        await publishMutation(String(message.conversation), message, { deleted: true });
        acknowledge({ success: true, message });
      } catch (error) {
        acknowledge({ success: false, message: error?.status ? error.message : "Could not delete message", ...(error?.status ? { status: error.status } : {}) });
      }
    });

    socket.on("message:reaction:add", async (payload, acknowledge = () => {}) => {
      if (!isPlainObject(payload) || Object.keys(payload).some((key) => !["messageId", "emoji"].includes(key))) {
        acknowledge({ success: false, message: "Invalid reaction request" });
        return;
      }
      try {
        const result = await service.addReaction(userId, payload.messageId, payload.emoji);
        if (result.changed) await publishMutation(String(result.message.conversation), result.message);
        acknowledge({ success: true, ...result });
      } catch (error) {
        acknowledge({ success: false, message: error?.status ? error.message : "Could not add reaction", ...(error?.status ? { status: error.status } : {}) });
      }
    });

    socket.on("message:reaction:remove", async (payload, acknowledge = () => {}) => {
      if (!isPlainObject(payload) || Object.keys(payload).some((key) => !["messageId", "emoji"].includes(key))) {
        acknowledge({ success: false, message: "Invalid reaction request" });
        return;
      }
      try {
        const result = await service.removeReaction(userId, payload.messageId, payload.emoji);
        if (result.changed) await publishMutation(String(result.message.conversation), result.message);
        acknowledge({ success: true, ...result });
      } catch (error) {
        acknowledge({ success: false, message: error?.status ? error.message : "Could not remove reaction", ...(error?.status ? { status: error.status } : {}) });
      }
    });
  });

  return io;
}

module.exports = { createMessageSocket, userRoom, conversationRoom };
