const Comment = require("../models/Comment");
const Like = require("../models/Like");
const Post = require("../models/Post");
const { notify } = require("../services/activity");

const POST_ID_PATTERN = /^[a-f\d]{24}$/i;
const MAX_COMMENT_LENGTH = 2000;

const validatePostId = (postId, res) => {
  if (POST_ID_PATTERN.test(postId || "")) return true;
  res.status(400).json({ success: false, message: "Invalid post id" });
  return false;
};

const findPost = async (postId) => Post.exists({ _id: postId });

exports.likePost = async (req, res) => {
  const { postId } = req.params;
  if (!validatePostId(postId, res)) return;

  try {
    const post = await Post.findById(postId).select("author");
    if (!post) {
      return res.status(404).json({ success: false, message: "Post not found" });
    }

    const like = await Like.updateOne(
      { post: postId, user: req.auth.userId },
      { $setOnInsert: { post: postId, user: req.auth.userId } },
      { upsert: true }
    );

    if (like.upsertedId) await notify({
      recipient: post.author, actor: req.auth.userId, type: "like", event: like.upsertedId, post: postId,
    });
    const likes = await Like.countDocuments({ post: postId });
    return res.status(200).json({ success: true, isLiked: true, likes });
  } catch (error) {
    if (error?.code === 11000) {
      const likes = await Like.countDocuments({ post: postId });
      return res.status(200).json({ success: true, isLiked: true, likes });
    }
    console.error("Post like failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not like post" });
  }
};

exports.unlikePost = async (req, res) => {
  const { postId } = req.params;
  if (!validatePostId(postId, res)) return;

  try {
    const post = await findPost(postId);
    if (!post) {
      return res.status(404).json({ success: false, message: "Post not found" });
    }

    await Like.deleteOne({ post: postId, user: req.auth.userId });
    const likes = await Like.countDocuments({ post: postId });
    return res.status(200).json({ success: true, isLiked: false, likes });
  } catch (error) {
    console.error("Post unlike failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not unlike post" });
  }
};

exports.listComments = async (req, res) => {
  const { postId } = req.params;
  if (!validatePostId(postId, res)) return;

  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 30;
  const before = req.query.before ? new Date(req.query.before) : null;
  if (before && Number.isNaN(before.getTime())) {
    return res.status(400).json({ success: false, message: "Invalid before date" });
  }

  try {
    if (!await findPost(postId)) {
      return res.status(404).json({ success: false, message: "Post not found" });
    }

    const filter = { post: postId };
    if (before) filter.createdAt = { $lt: before };
    const comments = await Comment.find(filter)
      .populate("author", "name username profilePicture")
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean();

    return res.status(200).json({ success: true, comments });
  } catch (error) {
    console.error("Comment list failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not load comments" });
  }
};

exports.createComment = async (req, res) => {
  const { postId } = req.params;
  if (!validatePostId(postId, res)) return;

  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body)
    ? req.body.body
    : undefined;
  if (typeof body !== "string" || !body.trim() || body.trim().length > MAX_COMMENT_LENGTH) {
    return res.status(400).json({
      success: false,
      message: "Comment must be between 1 and 2000 characters",
    });
  }

  try {
    const post = await Post.findById(postId).select("author");
    if (!post) return res.status(404).json({ success: false, message: "Post not found" });
    const comment = await Comment.create({
      post: postId,
      author: req.auth.userId,
      body: body.trim(),
    });
    await notify({ recipient: post.author, actor: req.auth.userId, type: "comment", event: comment._id, post: postId });
    await comment.populate("author", "name username profilePicture");
    return res.status(201).json({ success: true, comment: comment.toObject() });
  } catch (error) {
    if (error?.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Comment is invalid" });
    }
    console.error("Comment creation failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not create comment" });
  }
};
