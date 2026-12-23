const Conversation = require("../models/Conversation");

const { notify } = require("../services/activity");
let ioInstance;

function configureMessagePublisher(io) {
  ioInstance = io;
}

async function publishPersistedMessage(conversationId, message) {
  if (!ioInstance) return;
  try {
    const conversation = await Conversation.findById(conversationId).select("participants").lean();
    if (!conversation) return;

    const payload = {
      conversationId: String(conversationId),
      message,
      lastMessageAt: message.createdAt || new Date(),
    };
    for (const participantId of conversation.participants) {
      const room = `user:${String(participantId)}`;
      ioInstance.to(room).emit("message:new", payload);
      await notify({ recipient: participantId, actor: message.sender?._id || message.sender,
        type: "message", event: message._id, conversation: conversationId });
      ioInstance.to(room).emit("conversation:updated", {
        conversationId: payload.conversationId,
        lastMessage: message,
        lastMessageAt: payload.lastMessageAt,
      });
    }
  } catch {
    // Delivery is best-effort; persistence and REST responses remain authoritative.
    console.warn("Persisted message event could not be published");
  }
}

async function publishMessageMutation(conversationId, message, { deleted = false } = {}) {
  if (!ioInstance) return;
  try {
    const conversation = await Conversation.findById(conversationId)
      .select("participants lastMessage lastMessageAt")
      .populate({ path: "lastMessage", populate: { path: "sender", select: "name username profilePicture" } })
      .lean();
    if (!conversation) return;
    const payload = { conversationId: String(conversationId), message };
    const latestMessageId = conversation.lastMessage?._id || conversation.lastMessage;
    const isLatestMessage = String(latestMessageId) === String(message._id);
    for (const participantId of conversation.participants) {
      const room = `user:${String(participantId)}`;
      ioInstance.to(room).emit(deleted ? "message:deleted" : "message:updated", payload);
      ioInstance.to(room).emit("conversation:updated", {
        conversationId: payload.conversationId,
        lastMessage: isLatestMessage ? message : conversation.lastMessage,
        lastMessageAt: conversation.lastMessageAt,
      });
    }
  } catch {
    console.warn("Persisted message mutation could not be published");
  }
}

function disconnectUser(id) {
  ioInstance?.in("user:" + id).disconnectSockets(true);
}

module.exports = { disconnectUser, configureMessagePublisher, publishPersistedMessage, publishMessageMutation };
