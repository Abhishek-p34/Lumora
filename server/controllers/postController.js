const Post = require("../models/Post");
const Follow = require("../models/Follow");
const Like = require("../models/Like");
const Comment = require("../models/Comment");
const { deleteImage, uploadImage } = require("../services/storageService");

const POST_ID_PATTERN = /^[a-f\d]{24}$/i;
const MAX_CAPTION_LENGTH = 2200;
const MAX_POST_IMAGES = 5;

const redactSensitiveText = (value) => {
  let safeText = String(value || "");
  for (const variable of ["SUPABASE_SECRET_KEY", "JWT_SECRET", "MONGODB_URI"]) {
    const secret = process.env[variable];
    if (secret) safeText = safeText.replaceAll(secret, "[REDACTED]");
  }
  return safeText
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED_JWT]")
    .replace(/(supabase[_ -]?secret[_ -]?key|jwt[_ -]?secret|password|token)([\s=:]+)[^\s,;&]+/gi, "$1$2[REDACTED]")
    .replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, "$1[REDACTED]@");
};

const getSafeErrorDetails = (error) => ({
  name: redactSensitiveText(error?.name || "UnknownError"),
  message: redactSensitiveText(error?.message || "No error message provided"),
  ...(Number.isInteger(error?.http_code) ? { httpCode: error.http_code } : {}),
  ...(typeof error?.code === "string" || Number.isInteger(error?.code)
    ? { code: redactSensitiveText(error.code) }
    : {}),
});

const getRequestBody = (body) =>
  body && typeof body === "object" && !Array.isArray(body) ? body : {};

const extractHashtags = (caption) => {
  const matches = caption.matchAll(/#([\p{L}\p{N}_]{1,64})/gu);
  return [...new Set([...matches].map((match) => match[1].normalize("NFKC").toLowerCase()))];
};

const parseRemoveMediaIds = (value) => {
  if (value === undefined) return [];
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed) || parsed.length > MAX_POST_IMAGES) return null;
  if (parsed.some((id) => typeof id !== "string" || !id.trim())) return null;
  return [...new Set(parsed.map((id) => id.trim()))];
};

const uploadImages = async (files, userId) => {
  const results = await Promise.allSettled(
    files.map((file) => uploadImage(file.buffer, userId, "posts", file.mimetype))
  );
  const uploaded = results
    .filter((result) => result.status === "fulfilled")
    .map((result) => result.value);
  const failed = results.find((result) => result.status === "rejected");

  if (failed) {
    const error = failed.reason instanceof Error
      ? failed.reason
      : new Error(failed.reason?.message || "One or more images could not be uploaded");
    if (failed.reason?.statusCode !== undefined) error.statusCode = failed.reason.statusCode;
    if (failed.reason?.code !== undefined) error.code = failed.reason.code;
    error.cleanupFailures = await cleanupImages(uploaded, userId);
    throw error;
  }

  return uploaded;
};

const cleanupImages = async (media, userId) => {
  const publicIds = media.map((item) => item.publicId).filter(Boolean);
  const results = await Promise.allSettled(publicIds.map((publicId) => deleteImage(publicId, userId)));
  const failures = results.filter((result) => result.status === "rejected");
  failures.forEach((failure) => {
    console.error("Post image cleanup failed:", failure.reason?.name || "UnknownError");
  });
  return failures.length;
};

const populatePost = (query) => query.populate("author", "name username profilePicture");

const listPosts = async (filter, req, res) => {
  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 50) : 20;
  const before = req.query.before ? new Date(req.query.before) : null;
  if (before && Number.isNaN(before.getTime())) {
    return res.status(400).json({ success: false, message: "Invalid before date" });
  }
  if (before) filter.createdAt = { $lt: before };

  try {
    const posts = await populatePost(
      Post.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit)
    ).lean();
    const postIds = posts.map((post) => post._id);
    if (!postIds.length) return res.status(200).json({ success: true, posts: [] });

    const [likeCounts, commentCounts, likedByUser] = await Promise.all([
      Like.aggregate([
        { $match: { post: { $in: postIds } } },
        { $group: { _id: "$post", count: { $sum: 1 } } },
      ]),
      Comment.aggregate([
        { $match: { post: { $in: postIds } } },
        { $group: { _id: "$post", count: { $sum: 1 } } },
      ]),
      req.auth?.userId
        ? Like.find({ post: { $in: postIds }, user: req.auth.userId }).distinct("post")
        : [],
    ]);

    const likeCountByPost = new Map(likeCounts.map((item) => [String(item._id), item.count]));
    const commentCountByPost = new Map(commentCounts.map((item) => [String(item._id), item.count]));
    const likedIds = new Set(likedByUser.map(String));

    return res.status(200).json({
      success: true,
      posts: posts.map((post) => ({
        ...post,
        likes: likeCountByPost.get(String(post._id)) || 0,
        commentsCount: commentCountByPost.get(String(post._id)) || 0,
        isLiked: likedIds.has(String(post._id)),
      })),
    });
  } catch (error) {
    console.error("Post list failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not load posts" });
  }
};

exports.getFeed = async (req, res) => {
  if (req.query.postId !== undefined) {
    if (typeof req.query.postId !== "string" || !POST_ID_PATTERN.test(req.query.postId)) {
      return res.status(400).json({ message: "Invalid post ID." });
    }
    return listPosts({ _id: req.query.postId, author: req.auth.userId }, req, res);
  }
  try {
    const followingIds = await Follow.distinct("following", { follower: req.auth.userId });
    followingIds.push(req.auth.userId);
    return listPosts({ author: { $in: followingIds } }, req, res);
  } catch (error) {
    console.error("Feed lookup failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not load feed" });
  }
};

exports.getExploreFeed = (req, res) => {
  const { author } = req.query;
  if (author !== undefined && (typeof author !== "string" || !POST_ID_PATTERN.test(author))) {
    return res.status(400).json({ success: false, message: "Invalid author id" });
  }
  return listPosts(author ? { author } : {}, req, res);
};

exports.searchHashtag = async (req, res) => {
  const rawTag = typeof req.query.q === "string" ? req.query.q.trim().replace(/^#/, "") : "";
  const tag = rawTag.normalize("NFKC").toLowerCase();
  if (!/^[\p{L}\p{N}_]{1,64}$/u.test(tag)) {
    return res.status(400).json({ success: false, message: "Enter a valid hashtag" });
  }

  return listPosts({ hashtags: tag }, req, res);
};

exports.createPost = async (req, res) => {
  const body = getRequestBody(req.body);
  const caption = typeof body.caption === "string" ? body.caption.trim() : "";
  const files = req.files || [];

  if (caption.length > MAX_CAPTION_LENGTH) {
    return res.status(400).json({ success: false, message: "Caption is too long" });
  }
  if (!caption && !files.length) {
    return res.status(400).json({ success: false, message: "A post needs text or at least one image" });
  }

  let media = [];
  let createdPost;
  let failureStage = "image upload";
  try {
    media = await uploadImages(files, req.auth.userId);
    failureStage = "database save";
    createdPost = await Post.create({
      author: req.auth.userId,
      caption,
      media,
      hashtags: extractHashtags(caption),
    });
    failureStage = "author population";
    await createdPost.populate("author", "name username profilePicture");
    return res.status(201).json({ success: true, post: createdPost.toObject() });
  } catch (error) {
    let cleanupFailures = Number(error?.cleanupFailures) || 0;
    if (createdPost) {
      try {
        await createdPost.deleteOne();
      } catch (cleanupError) {
        console.error("Failed to roll back post after create error:", getSafeErrorDetails(cleanupError));
        cleanupFailures += 1;
      }
    }
    if (media.length) cleanupFailures += await cleanupImages(media, req.auth.userId);
    console.error("Post creation failed:", {
      stage: failureStage,
      imageCount: files.length,
      error: getSafeErrorDetails(error),
    });
    if (error?.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Post data is invalid" });
    }
    const missingConfig = error?.message === "Supabase Storage server configuration is incomplete"
      || error?.message === "Supabase Storage bucket must be lumora-media";
    return res.status(missingConfig ? 503 : 502).json({
      success: false,
      message: missingConfig ? "Image uploads are not configured" : "Could not create post",
      ...(cleanupFailures ? { warning: `${cleanupFailures} uploaded image(s) may need cleanup` } : {}),
    });
  }
};

exports.updatePost = async (req, res) => {
  const { postId } = req.params;
  if (!POST_ID_PATTERN.test(postId)) {
    return res.status(400).json({ success: false, message: "Invalid post id" });
  }

  const body = getRequestBody(req.body);
  const allowedFields = new Set(["caption", "replaceImages", "removeMediaPublicIds"]);
  if (Object.keys(body).some((key) => !allowedFields.has(key))) {
    return res.status(400).json({ success: false, message: "Post contains unsupported fields" });
  }

  const hasCaption = Object.hasOwn(body, "caption");
  if (hasCaption && (typeof body.caption !== "string" || body.caption.trim().length > MAX_CAPTION_LENGTH)) {
    return res.status(400).json({ success: false, message: "Caption must be 2200 characters or fewer" });
  }

  const removeIds = parseRemoveMediaIds(body.removeMediaPublicIds);
  if (!removeIds) {
    return res.status(400).json({ success: false, message: "removeMediaPublicIds must be a JSON array of image IDs" });
  }

  const replaceImages = body.replaceImages === true || body.replaceImages === "true";
  if (body.replaceImages !== undefined && ![true, false, "true", "false"].includes(body.replaceImages)) {
    return res.status(400).json({ success: false, message: "replaceImages must be true or false" });
  }

  let uploaded = [];
  let postSaved = false;
  try {
    const post = await Post.findOne({ _id: postId, author: req.auth.userId });
    if (!post) {
      return res.status(404).json({ success: false, message: "Post not found" });
    }

    const existingMedia = post.media.map((item) => item.toObject());
    const existingPublicIds = new Set(existingMedia.map((item) => item.publicId).filter(Boolean));
    if (removeIds.some((id) => !existingPublicIds.has(id))) {
      return res.status(400).json({ success: false, message: "An image does not belong to this post" });
    }

    const files = req.files || [];
    uploaded = await uploadImages(files, req.auth.userId);

    const removedMedia = replaceImages
      ? existingMedia
      : existingMedia.filter((item) => removeIds.includes(item.publicId));
    const retainedMedia = replaceImages
      ? []
      : existingMedia.filter((item) => !removeIds.includes(item.publicId));
    const nextMedia = [...retainedMedia, ...uploaded];
    if (nextMedia.length > MAX_POST_IMAGES) {
      await cleanupImages(uploaded, req.auth.userId);
      uploaded = [];
      return res.status(400).json({ success: false, message: "A post can contain at most 5 images" });
    }

    const nextCaption = hasCaption ? body.caption.trim() : post.caption;
    if (!nextCaption && !nextMedia.length) {
      await cleanupImages(uploaded, req.auth.userId);
      uploaded = [];
      return res.status(400).json({ success: false, message: "A post needs text or at least one image" });
    }

    post.caption = nextCaption;
    post.media = nextMedia;
    post.hashtags = extractHashtags(nextCaption);
    await post.save();
    postSaved = true;

    const cleanupCount = await cleanupImages(removedMedia, req.auth.userId);
    await post.populate("author", "name username profilePicture");

    return res.status(200).json({
      success: true,
      post: post.toObject(),
      ...(cleanupCount ? { warning: `${cleanupCount} replaced or removed image(s) could not be deleted` } : {}),
    });
  } catch (error) {
    let cleanupFailures = Number(error?.cleanupFailures) || 0;
    if (uploaded.length && !postSaved) {
      cleanupFailures += await cleanupImages(uploaded, req.auth.userId);
    }
    console.error("Post update failed:", error?.name || "UnknownError");
    if (error?.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Post data is invalid" });
    }
    const missingConfig = error?.message === "Supabase Storage server configuration is incomplete"
      || error?.message === "Supabase Storage bucket must be lumora-media";
    return res.status(missingConfig ? 503 : 502).json({
      success: false,
      message: missingConfig ? "Image uploads are not configured" : "Could not update post",
      ...(cleanupFailures ? { warning: `${cleanupFailures} uploaded image(s) may need cleanup` } : {}),
    });
  }
};

exports.deletePost = async (req, res) => {
  const { postId } = req.params;
  if (!POST_ID_PATTERN.test(postId)) {
    return res.status(400).json({ success: false, message: "Invalid post id" });
  }

  try {
    const post = await Post.findOneAndDelete({ _id: postId, author: req.auth.userId });
    if (!post) {
      return res.status(404).json({ success: false, message: "Post not found" });
    }

    const cleanup = await Promise.allSettled([
      Like.deleteMany({ post: post._id }),
      Comment.deleteMany({ post: post._id }),
    ]);
    const incomplete = cleanup.some((result) => result.status === "rejected");
    if (incomplete) console.error("Interaction cleanup failed for deleted post", post._id);
    const cleanupCount = await cleanupImages(post.media, req.auth.userId);
    return res.status(200).json({
      success: true,
      message: "Post deleted",
      ...(incomplete ? { interactionWarning: "Some related records require cleanup" } : {}),
      ...(cleanupCount ? { warning: `${cleanupCount} image(s) could not be deleted from storage` } : {}),
    });
  } catch (error) {
    console.error("Post deletion failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not delete post" });
  }
};
