const messageService = require("../services/messageService");
const { publishPersistedMessage, publishMessageMutation } = require("../realtime/messagePublisher");
const translationService = require("../services/translationService");
const { translateText } = require("../services/translationService");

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
    if (!result.duplicate) await publishPersistedMessage(req.params.id, result.message);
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
    await publishMessageMutation(String(message.conversation), message);
    return res.status(200).json({ success: true, message });
  } catch (error) {
    return sendError(res, error, "Could not edit message");
  }
};

exports.deleteMessage = async (req, res) => {
  try {
    const message = await messageService.deleteMessage(req.auth.userId, req.params.messageId);
    await publishMessageMutation(String(message.conversation), message, { deleted: true });
    return res.status(200).json({ success: true, message });
  } catch (error) {
    return sendError(res, error, "Could not delete message");
  }
};

exports.addReaction = async (req, res) => {
  if (!isPlainObject(req.body) || Object.keys(req.body).some((key) => key !== "emoji") || typeof req.body.emoji !== "string") {
    return res.status(400).json({ success: false, message: "A reaction emoji is required" });
  }
  try {
    const result = await messageService.addReaction(req.auth.userId, req.params.messageId, req.body.emoji);
    if (result.changed) await publishMessageMutation(String(result.message.conversation), result.message);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, "Could not add reaction");
  }
};

exports.removeReaction = async (req, res) => {
  if (!isPlainObject(req.body) || Object.keys(req.body).some((key) => key !== "emoji") || typeof req.body.emoji !== "string") {
    return res.status(400).json({ success: false, message: "A reaction emoji is required" });
  }
  try {
    const result = await messageService.removeReaction(req.auth.userId, req.params.messageId, req.body.emoji);
    if (result.changed) await publishMessageMutation(String(result.message.conversation), result.message);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, "Could not remove reaction");
  }
};

exports.listTranslationLanguages = async (req, res) => {
  return res.status(200).json({
    success: true,
    languages: translationService.SUPPORTED_LANGUAGES,
  });
};

exports.translateStoredMessage = async (req, res) => {
  if (!isPlainObject(req.body)
    || Object.keys(req.body).some((key) => !["sourceLanguage", "targetLanguage"].includes(key))) {
    return res.status(400).json({ success: false, message: "Invalid translation request" });
  }
  if (req.body.sourceLanguage !== undefined && typeof req.body.sourceLanguage !== "string") {
    return res.status(400).json({ success: false, message: "Source language must be text" });
  }
  if (typeof req.body.targetLanguage !== "string") {
    return res.status(400).json({ success: false, message: "A target language is required" });
  }
  try {
    const result = await translationService.translateMessage(
      req.auth.userId,
      req.params.messageId,
      req.body.sourceLanguage,
      req.body.targetLanguage
    );
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, "Could not translate message");
  }
};

exports.translateMessage = async (req, res) => {
  const { text, sourceLanguage = "auto", targetLanguage } = req.body || {};

  if (
    typeof text !== "string" ||
    !text.trim() ||
    typeof targetLanguage !== "string"
  ) {
    return res.status(400).json({
      success: false,
      message: "Text and target language are required.",
    });
  }

  try {
    const result = await translateText({
      text,
      sourceLanguage,
      targetLanguage,
    });

    return res.status(200).json({
      success: true,
      translation: result,
    });
  } catch (error) {
    console.error("Translation failed:", error.message);

    return res.status(error.status || 502).json({
      success: false,
      message: error.message || "Translation failed.",
    });
  }
};
