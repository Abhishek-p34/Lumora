const User = require("../models/User");
const Follow = require("../models/Follow");
const { notify } = require("../services/activity");
const { deleteImage, uploadImage } = require("../services/storageService");

const USER_ID_PATTERN = /^[a-f\d]{24}$/i;
const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._]{1,28}[a-z0-9])$/;

const isValidUserId = (value) => USER_ID_PATTERN.test(value || "");

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  username: user.username,
  profilePicture: user.profilePicture,
  bio: user.bio,
  createdAt: user.createdAt,
});

const sendError = (res, message = "Could not complete the request") =>
  res.status(500).json({ success: false, message });

exports.searchCreators = async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query.length < 2 || query.length > 50) {
    return res.status(200).json({ success: true, users: [] });
  }

  const expression = new RegExp(escapeRegex(query), "i");
  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 30) : 15;

  try {
    const users = await User.find({
      $or: [{ username: expression }, { name: expression }],
    })
      .select("name username profilePicture bio createdAt")
      .sort({ username: 1 })
      .limit(limit)
      .lean();

    let followingIds = new Set();
    if (req.auth?.userId && users.length) {
      const ids = await Follow.distinct("following", {
        follower: req.auth.userId,
        following: { $in: users.map((user) => user._id) },
      });
      followingIds = new Set(ids.map(String));
    }

    return res.status(200).json({
      success: true,
      users: users.map((user) => ({
        ...publicUser(user),
        isFollowing: followingIds.has(String(user._id)),
      })),
    });
  } catch (error) {
    console.error("Creator search failed:", error?.name || "UnknownError");
    return sendError(res, "Could not search creators");
  }
};

exports.getProfile = async (req, res) => {
  const username = typeof req.params.username === "string"
    ? req.params.username.trim().toLowerCase()
    : "";
  if (!USERNAME_PATTERN.test(username)) {
    return res.status(400).json({ success: false, message: "Invalid username" });
  }

  try {
    const user = await User.findOne({ username })
      .select("name username profilePicture bio createdAt")
      .lean();
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const [followersCount, followingCount, isFollowing] = await Promise.all([
      Follow.countDocuments({ following: user._id }),
      Follow.countDocuments({ follower: user._id }),
      req.auth?.userId
        ? Follow.exists({ follower: req.auth.userId, following: user._id })
        : null,
    ]);

    return res.status(200).json({
      success: true,
      user: {
        ...publicUser(user),
        followersCount,
        followingCount,
        isFollowing: Boolean(isFollowing),
      },
    });
  } catch (error) {
    console.error("Profile lookup failed:", error?.name || "UnknownError");
    return sendError(res, "Could not load profile");
  }
};

exports.getOwnProfile = async (req, res) => {
  try {
    const user = await User.findById(req.auth.userId)
      .select("name username email profilePicture bio createdAt")
      .lean();
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const [followersCount, followingCount] = await Promise.all([
      Follow.countDocuments({ following: user._id }),
      Follow.countDocuments({ follower: user._id }),
    ]);
    return res.status(200).json({ success: true, user: { ...user, followersCount, followingCount } });
  } catch (error) {
    console.error("Own profile lookup failed:", error?.name || "UnknownError");
    return sendError(res, "Could not load profile");
  }
};

exports.updateOwnProfile = async (req, res) => {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body)
    ? req.body
    : {};
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !["name", "bio"].includes(key))) {
    return res.status(400).json({
      success: false,
      message: "Only name and bio can be updated here",
    });
  }

  const updates = {};
  if (Object.hasOwn(body, "name")) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 80) {
      return res.status(400).json({ success: false, message: "Name must be 1 to 80 characters" });
    }
    updates.name = body.name.trim();
  }
  if (Object.hasOwn(body, "bio")) {
    if (typeof body.bio !== "string" || body.bio.trim().length > 160) {
      return res.status(400).json({ success: false, message: "Bio must be 160 characters or fewer" });
    }
    updates.bio = body.bio.trim();
  }

  try {
    const user = await User.findByIdAndUpdate(
      req.auth.userId,
      { $set: updates },
      { returnDocument: "after", runValidators: true, select: "name username email profilePicture bio createdAt" }
    ).lean();
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    return res.status(200).json({ success: true, user });
  } catch (error) {
    console.error("Profile update failed:", error?.name || "UnknownError");
    return sendError(res, "Could not update profile");
  }
};

exports.uploadProfilePicture = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: "Select an image to upload" });
  }

  let uploadedImage;
  try {
    const user = await User.findById(req.auth.userId).select("+profilePicturePublicId");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    uploadedImage = await uploadImage(req.file.buffer, user._id.toString(), "profile", req.file.mimetype);
    const previousPublicId = user.profilePicturePublicId;
    user.profilePicture = uploadedImage.url;
    user.profilePicturePublicId = uploadedImage.publicId;
    await user.save();

    let cleanupWarning;
    if (previousPublicId && previousPublicId !== uploadedImage.publicId) {
      try {
        await deleteImage(previousPublicId, user._id.toString());
      } catch (error) {
        console.error("Previous profile image cleanup failed:", error?.name || "UnknownError");
        cleanupWarning = "The new picture was saved, but the previous image could not be deleted.";
      }
    }

    return res.status(200).json({
      success: true,
      user: publicUser(user),
      ...(cleanupWarning ? { warning: cleanupWarning } : {}),
    });
  } catch (error) {
    if (uploadedImage?.publicId) {
      try {
        await deleteImage(uploadedImage.publicId, req.auth.userId);
      } catch (cleanupError) {
        console.error("New profile image cleanup failed:", cleanupError?.name || "UnknownError");
      }
    }

    const missingConfig = error?.message === "Supabase Storage server configuration is incomplete"
      || error?.message === "Supabase Storage bucket must be lumora-media";
    console.error("Profile image upload failed:", error?.name || "UnknownError");
    return res.status(missingConfig ? 503 : 502).json({
      success: false,
      message: missingConfig ? "Image uploads are not configured" : "Could not upload profile picture",
    });
  }
};

exports.removeProfilePicture = async (req, res) => {
  try {
    const user = await User.findById(req.auth.userId).select("+profilePicturePublicId");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const previousPublicId = user.profilePicturePublicId;
    if (previousPublicId) {
      try {
        await deleteImage(previousPublicId, user._id.toString());
      } catch (error) {
        console.error("Profile image deletion failed:", error?.name || "UnknownError");
        return res.status(502).json({ success: false, message: "Could not remove profile picture" });
      }
    }

    user.profilePicture = "";
    user.profilePicturePublicId = "";
    await user.save();

    return res.status(200).json({ success: true, user: publicUser(user) });
  } catch (error) {
    console.error("Profile picture removal failed:", error?.name || "UnknownError");
    return sendError(res, "Could not remove profile picture");
  }
};

const getFollowList = async (req, res, direction) => {
  const userId = req.params.userId;
  if (!isValidUserId(userId)) {
    return res.status(400).json({ success: false, message: "Invalid user id" });
  }

  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 50) : 20;
  const filter = direction === "followers" ? { following: userId } : { follower: userId };
  const populatePath = direction === "followers" ? "follower" : "following";

  try {
    const relationships = await Follow.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate(populatePath, "name username profilePicture")
      .lean();

    const users = relationships
      .map((relationship) => relationship[populatePath])
      .filter(Boolean)
      .map(publicUser);
    return res.status(200).json({ success: true, users });
  } catch (error) {
    console.error("Follow list lookup failed:", error?.name || "UnknownError");
    return sendError(res, "Could not load follow list");
  }
};

exports.getFollowers = (req, res) => getFollowList(req, res, "followers");
exports.getFollowing = (req, res) => getFollowList(req, res, "following");

exports.followUser = async (req, res) => {
  const requestedTargetId = req.params.userId;
  if (!isValidUserId(requestedTargetId)) {
    return res.status(400).json({ success: false, message: "Invalid user id" });
  }
  const targetId = requestedTargetId.toLowerCase();
  if (targetId === req.auth.userId.toLowerCase()) {
    return res.status(400).json({ success: false, message: "You cannot follow yourself" });
  }

  try {
    const targetExists = await User.exists({ _id: targetId });
    if (!targetExists) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const follow = await Follow.updateOne(
      { follower: req.auth.userId, following: targetId },
      { $setOnInsert: { follower: req.auth.userId, following: targetId } },
      { upsert: true }
    );

    if (follow.upsertedId) await notify({
      recipient: targetId, actor: req.auth.userId, type: "follow", event: follow.upsertedId,
    });
    return res.status(200).json({ success: true, isFollowing: true });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(200).json({ success: true, isFollowing: true });
    }
    console.error("Follow create failed:", error?.name || "UnknownError");
    return sendError(res, "Could not follow user");
  }
};

exports.unfollowUser = async (req, res) => {
  const requestedTargetId = req.params.userId;
  if (!isValidUserId(requestedTargetId)) {
    return res.status(400).json({ success: false, message: "Invalid user id" });
  }
  const targetId = requestedTargetId.toLowerCase();

  try {
    await Follow.deleteOne({ follower: req.auth.userId, following: targetId });
    return res.status(200).json({ success: true, isFollowing: false });
  } catch (error) {
    console.error("Unfollow failed:", error?.name || "UnknownError");
    return sendError(res, "Could not unfollow user");
  }
};
