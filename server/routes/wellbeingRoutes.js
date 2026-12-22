const express = require("express");
const authenticateToken = require("../middleware/authMiddleware");
const {
  getPreferences,
  updatePreferences,
  createSession,
  listSessions,
  getSummary,
} = require("../controllers/wellbeingController");

const router = express.Router();

router.use(authenticateToken);
router.get("/preferences", getPreferences);
router.patch("/preferences", updatePreferences);
router.post("/sessions", createSession);
router.get("/summary", getSummary);
router.get("/sessions", listSessions);
router.use(require("./wellness"));

module.exports = router;
