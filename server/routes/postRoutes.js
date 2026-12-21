const express = require("express");
const authenticateToken = require("../middleware/authMiddleware");
const { uploadPostImages } = require("../middleware/imageUpload");
const {
  getFeed,
  getExploreFeed,
  searchHashtag,
  createPost,
  updatePost,
  deletePost,
} = require("../controllers/postController");
const {
  likePost,
  unlikePost,
  listComments,
  createComment,
} = require("../controllers/postInteractionController");

const router = express.Router();

router.get("/feed", authenticateToken, getFeed);
router.get("/explore", authenticateToken.optional, getExploreFeed);
router.get("/hashtags", authenticateToken.optional, searchHashtag);
router.post("/", authenticateToken, uploadPostImages, createPost);
router.patch("/:postId", authenticateToken, uploadPostImages, updatePost);
router.delete("/:postId", authenticateToken, deletePost);
router.post("/:postId/likes", authenticateToken, likePost);
router.delete("/:postId/likes", authenticateToken, unlikePost);
router.get("/:postId/comments", authenticateToken, listComments);
router.post("/:postId/comments", authenticateToken, createComment);

module.exports = router;
