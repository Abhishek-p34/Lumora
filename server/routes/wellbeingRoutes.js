const express = require("express");
const authenticateToken = require("../middleware/authMiddleware");
const {
  getPreferences,
  updatePreferences,
  createSession,
  listSessions,
} = require("../controllers/wellbeingController");

const router = express.Router();

router.use(authenticateToken);
router.get("/preferences", getPreferences);
router.patch("/preferences", updatePreferences);
router.post("/sessions", createSession);
router.get("/sessions", listSessions);

module.exports = router;
