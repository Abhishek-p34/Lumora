const router = require("express").Router({ mergeParams: true });
const Job = require("../models/ScheduledMessage");
const messages = require("../services/messageService");

router.use(require("../middleware/authMiddleware"), async (req, res, next) => {
  const conversation = req.params.conversation;
  const sender = req.auth.userId;
  await messages.requireConversation(conversation, sender);
  req.scope = { conversation, sender };
  next();
});

function validate(req, res, next) {
  const { body, due } = req.body || {};
  if (typeof body !== "string" || !body.trim() || body.trim().length > messages.MAX_BODY_LENGTH ||
      typeof due !== "string" || !(Date.parse(due) > Date.now())) {
    return res.status(400).json({ message: "Enter a message and a future date and time." });
  }
  req.details = { body: body.trim(), due: new Date(due) };
  next();
}

router.get("/", async (req, res) => {
  const jobs = await Job.find(req.scope).sort({ due: -1 }).lean();
  res.json({ jobs });
});
router.post("/", validate, async (req, res) => {
  const job = await Job.create({ ...req.scope, ...req.details });
  res.status(201).json({ job });
});
router.param("id", (req, res, next, id) => {
  if (!messages.isObjectId(id)) return res.status(400).json({ message: "Invalid schedule ID." });
  req.scope._id = id;
  next();
});
function respond(res, job) {
  if (!job) return res.status(409).json({ message: "Delivery status changed. Refresh the list." });
  res.json({ job });
}
router.patch("/:id", validate, async (req, res) => {
  respond(res, await Job.findOneAndUpdate({ ...req.scope, status: "pending" },
    { $set: req.details }, { returnDocument: "after" }));
});
router.delete("/:id", async (req, res) => {
  respond(res, await Job.findOneAndDelete({ ...req.scope, status: { $in: ["pending", "failed"] } }));
});
router.post("/:id/retry", async (req, res) => {
  respond(res, await Job.findOneAndUpdate({ ...req.scope, status: "failed" },
    { $set: { status: "pending", attempts: 0, due: new Date() } }, { returnDocument: "after" }));
});
router.use((error, req, res, next) => {
  const known = error instanceof messages.MessageServiceError;
  res.status(known ? error.status : 500).json({ message: known ? error.message : "Schedule unavailable." });
});
module.exports = router;
