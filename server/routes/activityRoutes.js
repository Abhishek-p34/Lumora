const router = require("express").Router();
const Activity = require("../models/Activity");
const { changed } = require("../services/activity");
const { restoreHistory } = require("../services/activityHistory");
const Follow = require("../models/Follow");
const Comment = require("../models/Comment");
router.use(require("../middleware/authMiddleware"));
router.post("/sync", async (req, res) => {
  await restoreHistory(req.auth.userId);
  res.json({ success: true });
});
router.get("/", async (req, res) => {
  const recipient = req.auth.userId;
  const filter = { recipient };
  if (req.query.before !== undefined) {
    if (typeof req.query.before !== "string" || !/^[a-f\d]{24}$/i.test(req.query.before)) {
      return res.status(400).json({ message: "Invalid activity cursor." });
    }
    const cursor = await Activity.findOne({ _id: req.query.before, recipient }).select("createdAt").lean();
    if (!cursor) return res.status(400).json({ message: "Invalid activity cursor." });
    filter.$or = [{ createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, _id: { $lt: req.query.before } }];
  }
  const [unread, rows] = await Promise.all([
    Activity.countDocuments({ recipient, read: false }),
    req.query.count === "1" ? [] : Activity.find(filter).sort({ createdAt: -1, _id: -1 }).limit(31)
      .select("actor type event post conversation read createdAt")
      .populate("actor", "username profilePicture")
      .populate("post", "media.url").lean(),
  ]);
  const items = rows.slice(0, 30);
  const followers = items.filter((item) => item.type === "follow" && item.actor).map((item) => item.actor._id);
  const comments = items.filter((item) => item.type === "comment" && item.post).map((item) => item.event);
  const [following, replies] = await Promise.all([
    followers.length ? Follow.distinct("following", { follower: recipient, following: { $in: followers } }) : [],
    comments.length ? Comment.find({ _id: { $in: comments } }).select("body").lean() : [],
  ]);
  for (const item of items) {
    if (item.type === "follow") item.isFollowing = following.some((id) => String(id) === String(item.actor?._id));
    if (item.type === "comment") item.preview = replies.find((c) => String(c._id) === String(item.event))?.body.slice(0, 120);
    delete item.event;
  }
  res.set("Cache-Control", "no-store").json({ unread, items, more: rows.length > 30 });
});
router.patch("/:id/read", async (req, res) => {
  const recipient = req.auth.userId;
  const filter = { recipient, read: false };
  if (req.params.id !== "all") {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: "Invalid activity ID." });
    filter._id = req.params.id;
  }
  const result = await Activity.updateMany(filter, { $set: { read: true } });
  if (result.modifiedCount) changed(recipient);
  res.json({ success: true });
});
router.use((_error, _req, res, _next) => {
  res.status(500).json({ message: "Unable to update activity." });
});
module.exports = router;
