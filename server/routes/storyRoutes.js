const router = require("express").Router();
const Story = require("../models/Story");
const Follow = require("../models/Follow");
const auth = require("../middleware/authMiddleware");
const { uploadProfileImage: uploadPhoto } = require("../middleware/imageUpload");

router.use(auth);
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

async function visibleStories(userId) {
  const following = await Follow.distinct("following", { follower: userId });
  return {
    author: { $in: [userId, ...following] },
    expiresAt: { $gt: new Date() },
    mime: { $exists: true },
  };
}

router.get("/", async (req, res) => {
  const stories = await Story.find(await visibleStories(req.auth.userId))
    .select("author caption createdAt expiresAt")
    .populate("author", "username profilePicture")
    .sort({ createdAt: -1 }).limit(100).lean();
  res.json({ success: true, stories: stories.filter((item) => item.author) });
});

router.get("/:id/image", async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid story ID" });
  }
  const story = await Story.findOne({
    _id: req.params.id, ...await visibleStories(req.auth.userId),
  }).select("+image mime");
  if (!story?.image) return res.status(404).json({ success: false, message: "Story unavailable" });
  res.type(story.mime).send(story.image);
});

router.post("/", uploadPhoto, async (req, res) => {
  const caption = req.body?.caption ?? "";
  if (!req.file || typeof caption !== "string" || caption.trim().length > 500) {
    return res.status(400).json({ success: false, message: "Choose a photo and use up to 500 caption characters." });
  }
  const story = await Story.create({
    author: req.auth.userId, mediaType: "image", image: req.file.buffer,
    mime: req.file.mimetype, caption: caption.trim(),
  });
  res.status(201).json({ success: true, id: story._id });
});

router.use((_error, _req, res, _next) => {
  res.status(500).json({ success: false, message: "Could not process this story." });
});

module.exports = router;
