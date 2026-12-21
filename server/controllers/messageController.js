const messageService = require("../services/messageService");

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function sendError(res, error, fallback) {
  if (error?.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error?.name === "ValidationError" || error?.name === "CastError") {
    return res.status(400).json({ success: false, message: "Invalid messaging data" });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ success: false, message: "This message already exists" });
  }
  console.error("Messaging request failed:", error?.name || "UnknownError");
  return res.status(500).json({ success: false, message: fallback });
}

exports.listConversations = async (req, res) => {
  try {
    const result = await messageService.listConversations(req.auth.userId, {
      before: req.query.before,
      limit: req.query.limit,
      search: req.query.search,
    });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, "Could not load conversations");
  }
};

exports.createConversation = async (req, res) => {
  if (!isPlainObject(req.body) || Object.keys(req.body).some((key) => key !== "recipientId") || typeof req.body.recipientId !== "string") {
    return res.status(400).json({ success: false, message: "A recipientId is required" });
  }
  try {
    const conversation = await messageService.createDirectConversation(req.auth.userId, req.body.recipientId);
    await conversation.populate("participants", "name username profilePicture");
    return res.status(200).json({ success: true, conversation });
  } catch (error) {
    return sendError(res, error, "Could not create conversation");
  }
};

exports.listMessages = async (req, res) => {
  try {
    const result = await messageService.listMessages(req.auth.userId, req.params.id, {
      before: req.query.before,
      limit: req.query.limit,
    });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, "Could not load messages");
  }
};

exports.sendMessage = async (req, res) => {
  if (!isPlainObject(req.body) || Object.keys(req.body).some((key) => !["body", "clientMessageId", "replyTo"].includes(key))) {
    return res.status(400).json({ success: false, message: "Invalid message request" });
  }
  try {
    const result = await messageService.sendMessage(req.auth.userId, req.params.id, req.body);
    return res.status(result.duplicate ? 200 : 201).json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, "Could not send message");
  }
};

exports.editMessage = async (req, res) => {
  if (!isPlainObject(req.body) || Object.keys(req.body).some((key) => key !== "body") || typeof req.body.body !== "string") {
    return res.status(400).json({ success: false, message: "A message body is required" });
  }
  try {
    const message = await messageService.editMessage(req.auth.userId, req.params.messageId, req.body.body);
    return res.status(200).json({ success: true, message });
  } catch (error) {
    return sendError(res, error, "Could not edit message");
  }
};

exports.deleteMessage = async (req, res) => {
  try {
    const message = await messageService.deleteMessage(req.auth.userId, req.params.messageId);
    return res.status(200).json({ success: true, message });
  } catch (error) {
    return sendError(res, error, "Could not delete message");
  }
};
