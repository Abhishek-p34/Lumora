const express = require("express");
const authenticateToken = require("../middleware/authMiddleware");
const {
  listConversations,
  createConversation,
  listMessages,
  sendMessage,
  editMessage,
  deleteMessage,
} = require("../controllers/messageController");

const router = express.Router();

router.use(authenticateToken);
router.get("/conversations", listConversations);
router.post("/conversations", createConversation);
router.get("/conversations/:id/messages", listMessages);
router.post("/conversations/:id/messages", sendMessage);
router.patch("/:messageId", editMessage);
router.delete("/:messageId", deleteMessage);

module.exports = router;
