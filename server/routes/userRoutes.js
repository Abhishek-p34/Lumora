const express = require("express");
const authenticateToken = require("../middleware/authMiddleware");
const { uploadProfileImage } = require("../middleware/imageUpload");
const {
  searchCreators,
  getProfile,
  getOwnProfile,
  updateOwnProfile,
  uploadProfilePicture,
  removeProfilePicture,
  getFollowers,
  getFollowing,
  followUser,
  unfollowUser,
} = require("../controllers/userController");

const router = express.Router();

router.get("/search", authenticateToken.optional, searchCreators);
router.get("/me", authenticateToken, getOwnProfile);
router.patch("/me", authenticateToken, updateOwnProfile);
router.post("/me/profile-picture", authenticateToken, uploadProfileImage, uploadProfilePicture);
router.delete("/me/profile-picture", authenticateToken, removeProfilePicture);
router.get("/:userId/followers", getFollowers);
router.get("/:userId/following", getFollowing);
router.post("/:userId/follow", authenticateToken, followUser);
router.delete("/:userId/follow", authenticateToken, unfollowUser);
router.get("/:username", authenticateToken.optional, getProfile);

module.exports = router;
