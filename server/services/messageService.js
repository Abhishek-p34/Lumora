const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const User = require("../models/User");

const MAX_BODY_LENGTH = 5000;
const MAX_PAGE_SIZE = 100;

class MessageServiceError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "MessageServiceError";
    this.status = status;
  }
}

const isObjectId = (value) => typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
const normalizeId = (value) => String(value).toLowerCase();
const directKeyFor = (firstId, secondId) => [normalizeId(firstId), normalizeId(secondId)].sort().join(":");

function parseLimit(value, fallback = 30) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new MessageServiceError(400, "Invalid limit");
  return Math.min(parsed, MAX_PAGE_SIZE);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function requireConversation(conversationId, userId) {
  if (!isObjectId(conversationId)) throw new MessageServiceError(400, "Invalid conversation id");
  const conversation = await Conversation.findOne({ _id: conversationId, participants: userId });
  if (!conversation) throw new MessageServiceError(404, "Conversation not found");
  return conversation;
}

async function requireMessage(messageId, userId) {
  if (!isObjectId(messageId)) throw new MessageServiceError(400, "Invalid message id");
  const message = await Message.findById(messageId);
  if (!message) throw new MessageServiceError(404, "Message not found");
  await requireConversation(String(message.conversation), userId);
  return message;
}

function validateBody(body) {
  if (typeof body !== "string") throw new MessageServiceError(400, "Message body must be text");
  const trimmed = body.trim();
  if (!trimmed || trimmed.length > MAX_BODY_LENGTH) {
    throw new MessageServiceError(400, "Message body must be between 1 and 5000 characters");
  }
  return trimmed;
}

async function updateConversationSummary(conversationId, userId, message) {
  const messageAt = message.createdAt || new Date();
  await Conversation.updateOne(
    {
      _id: conversationId,
      participants: userId,
      $or: [
        { lastMessageAt: null },
        { lastMessageAt: { $lt: messageAt } },
        { lastMessageAt: messageAt, lastMessage: null },
        { lastMessageAt: messageAt, lastMessage: { $lt: message._id } },
      ],
    },
    { $set: { lastMessage: message._id, lastMessageAt: messageAt } }
  );
}

async function createDirectConversation(userId, recipientId) {
  if (!isObjectId(recipientId)) throw new MessageServiceError(400, "Invalid recipient id");
  if (normalizeId(userId) === normalizeId(recipientId)) throw new MessageServiceError(400, "You cannot message yourself");
  const recipientExists = await User.exists({ _id: recipientId });
  if (!recipientExists) throw new MessageServiceError(404, "Recipient not found");

  const participants = [userId, recipientId].sort((a, b) => normalizeId(a).localeCompare(normalizeId(b)));
  const directKey = directKeyFor(userId, recipientId);
  const found = await Conversation.findOne({ isGroup: false, directKey });
  if (found) return found;

  const legacy = await Conversation.findOne({
    participants: { $all: participants, $size: 2 },
    $or: [{ isGroup: false }, { isGroup: { $exists: false } }],
  });
  if (legacy) {
    try {
      legacy.directKey = directKey;
      await legacy.save();
      return legacy;
    } catch (error) {
      if (error?.code !== 11000) throw error;
      return Conversation.findOne({ isGroup: false, directKey });
    }
  }

  try {
    return await Conversation.create({ participants, isGroup: false, directKey });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const winner = await Conversation.findOne({ isGroup: false, directKey });
    if (winner) return winner;
    throw error;
  }
}

async function listConversations(userId, { before, limit, search } = {}) {
  const pageSize = parseLimit(limit);
  const filter = { participants: userId };
  const and = [];
  if (before) {
    if (!isObjectId(before)) throw new MessageServiceError(400, "Invalid before cursor");
    const cursor = await Conversation.findOne({ _id: before, participants: userId }).select("lastMessageAt").lean();
    if (!cursor) throw new MessageServiceError(400, "Invalid before cursor");
    const date = cursor.lastMessageAt || new Date(0);
    and.push({ $or: [{ lastMessageAt: { $lt: date } }, { lastMessageAt: date, _id: { $lt: before } }, { lastMessageAt: null, _id: { $lt: before } }] });
  }
  if (typeof search === "string" && search.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim().slice(0, 80)), "i");
    const users = await User.find({ _id: { $ne: userId }, $or: [{ username: pattern }, { name: pattern }] }).select("_id").limit(100).lean();
    const matchedIds = users.map((user) => user._id);
    if (!matchedIds.length) return { conversations: [], nextBefore: null };
    and.push({ participants: { $in: matchedIds } });
  }
  if (and.length) filter.$and = and;
  const rows = await Conversation.find(filter)
    .populate("participants", "name username profilePicture")
    .populate({ path: "lastMessage", populate: { path: "sender", select: "name username profilePicture" } })
    .sort({ lastMessageAt: -1, _id: -1 })
    .limit(pageSize + 1)
    .lean();
  const hasMore = rows.length > pageSize;
  const conversations = rows.slice(0, pageSize);
  return { conversations, nextBefore: hasMore ? String(conversations.at(-1)._id) : null };
}

async function listMessages(userId, conversationId, { before, limit } = {}) {
  await requireConversation(conversationId, userId);
  const pageSize = parseLimit(limit);
  const filter = { conversation: conversationId };
  if (before) {
    if (!isObjectId(before)) throw new MessageServiceError(400, "Invalid before cursor");
    const cursor = await Message.findOne({ _id: before, conversation: conversationId }).select("createdAt").lean();
    if (!cursor) throw new MessageServiceError(400, "Invalid before cursor");
    filter.$or = [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: before } }];
  }
  const rows = await Message.find(filter)
    .populate("sender", "name username profilePicture")
    .populate({ path: "replyTo", populate: { path: "sender", select: "name username profilePicture" } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(pageSize + 1)
    .lean();
  const hasMore = rows.length > pageSize;
  const messages = rows.slice(0, pageSize).reverse();
  return { messages, nextBefore: hasMore ? String(rows[pageSize - 1]._id) : null };
}

async function sendMessage(userId, conversationId, { body, clientMessageId, replyTo } = {}) {
  await requireConversation(conversationId, userId);
  const trimmedBody = validateBody(body);
  if (clientMessageId !== undefined && (typeof clientMessageId !== "string" || !clientMessageId.trim() || clientMessageId.trim().length > 128)) {
    throw new MessageServiceError(400, "Invalid clientMessageId");
  }
  const normalizedClientId = clientMessageId?.trim();
  if (normalizedClientId) {
    const previous = await Message.findOne({ sender: userId, clientMessageId: normalizedClientId });
    if (previous) {
      if (String(previous.conversation) !== String(conversationId) || previous.body !== trimmedBody) {
        throw new MessageServiceError(409, "clientMessageId was already used for another message");
      }
      await updateConversationSummary(conversationId, userId, previous);
      await previous.populate("sender", "name username profilePicture");
      return { message: previous, duplicate: true };
    }
  }
  let replyMessage;
  if (replyTo !== undefined && replyTo !== null && replyTo !== "") {
    if (!isObjectId(replyTo)) throw new MessageServiceError(400, "Invalid reply message id");
    replyMessage = await Message.findOne({ _id: replyTo, conversation: conversationId });
    if (!replyMessage || replyMessage.deletedForEveryoneAt) throw new MessageServiceError(400, "Reply message is unavailable");
  }
  let message;
  try {
    message = await Message.create({ conversation: conversationId, sender: userId, body: trimmedBody, clientMessageId: normalizedClientId, replyTo: replyMessage?._id });
  } catch (error) {
    if (error?.code !== 11000 || !normalizedClientId) throw error;
    const previous = await Message.findOne({ sender: userId, clientMessageId: normalizedClientId });
    if (!previous) throw error;
    if (String(previous.conversation) !== String(conversationId) || previous.body !== trimmedBody) {
      throw new MessageServiceError(409, "clientMessageId was already used for another message");
    }
    await updateConversationSummary(conversationId, userId, previous);
    await previous.populate("sender", "name username profilePicture");
    return { message: previous, duplicate: true };
  }
  await updateConversationSummary(conversationId, userId, message);
  await message.populate("sender", "name username profilePicture");
  if (replyMessage) await message.populate({ path: "replyTo", populate: { path: "sender", select: "name username profilePicture" } });
  return { message, duplicate: false };
}

async function editMessage(userId, messageId, body) {
  const message = await requireMessage(messageId, userId);
  if (String(message.sender) !== String(userId)) throw new MessageServiceError(403, "Only the sender can edit this message");
  if (message.deletedForEveryoneAt) throw new MessageServiceError(409, "Deleted messages cannot be edited");
  message.body = validateBody(body);
  message.editedAt = new Date();
  await message.save();
  await message.populate("sender", "name username profilePicture");
  return message;
}

async function deleteMessage(userId, messageId) {
  const message = await requireMessage(messageId, userId);
  if (String(message.sender) !== String(userId)) throw new MessageServiceError(403, "Only the sender can delete this message");
  if (!message.deletedForEveryoneAt) {
    message.deletedForEveryoneAt = new Date();
    message.body = "";
    await message.save();
  }
  return message;
}

function validateReaction(emoji) {
  if (typeof emoji !== "string") throw new MessageServiceError(400, "Reaction must be text");
  const trimmed = emoji.trim();
  if (!trimmed || trimmed.length > 32) throw new MessageServiceError(400, "Reaction must be between 1 and 32 characters");
  return trimmed;
}

async function changeReaction(userId, messageId, emoji, update, { disallowOwnMessage = false } = {}) {
  const message = await requireMessage(messageId, userId);
  if (disallowOwnMessage && String(message.sender) === String(userId)) {
    throw new MessageServiceError(403, "You cannot react to your own message");
  }
  if (message.deletedForEveryoneAt) throw new MessageServiceError(409, "Deleted messages cannot have reactions");
  const result = await Message.updateOne(
    { _id: messageId, deletedForEveryoneAt: null },
    update
  );
  if (!result.matchedCount && !result.n) throw new MessageServiceError(409, "Deleted messages cannot have reactions");
  const updated = await Message.findById(messageId);
  if (!updated) throw new MessageServiceError(404, "Message not found");
  await updated.populate("sender", "name username profilePicture");
  await updated.populate("reactions.user", "name username profilePicture");
  return { message: updated, changed: Boolean(result.modifiedCount ?? result.nModified) };
}

async function addReaction(userId, messageId, emoji) {
  const normalizedEmoji = validateReaction(emoji);
  return changeReaction(userId, messageId, normalizedEmoji, {
    $addToSet: { reactions: { user: userId, emoji: normalizedEmoji } },
  }, { disallowOwnMessage: true });
}

async function removeReaction(userId, messageId, emoji) {
  const normalizedEmoji = validateReaction(emoji);
  return changeReaction(userId, messageId, normalizedEmoji, {
    $pull: { reactions: { user: userId, emoji: normalizedEmoji } },
  });
}

module.exports = {
  MessageServiceError,
  MAX_BODY_LENGTH,
  MAX_PAGE_SIZE,
  isObjectId,
  parseLimit,
  directKeyFor,
  requireMessage,
  requireConversation,
  createDirectConversation,
  listConversations,
  listMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  addReaction,
  removeReaction,
};
