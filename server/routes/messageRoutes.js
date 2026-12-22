const express = require("express");
const authenticateToken = require("../middleware/authMiddleware");
const {
  listConversations,
  createConversation,
  listMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  addReaction,
  removeReaction,
  translateMessage,
  translateStoredMessage,
  listTranslationLanguages,
} = require("../controllers/messageController");

const router = express.Router();

router.use(authenticateToken);
router.post("/translate", translateMessage);
router.get("/conversations", listConversations);
router.post("/conversations", createConversation);
router.get("/conversations/:id/messages", listMessages);
router.post("/conversations/:id/messages", sendMessage);
router.patch("/:messageId", editMessage);
router.delete("/:messageId", deleteMessage);
router.post("/:messageId/reactions", addReaction);
router.delete("/:messageId/reactions", removeReaction);
router.get("/translation/languages", listTranslationLanguages);
router.post("/:messageId/translate", translateStoredMessage);

module.exports = router;
