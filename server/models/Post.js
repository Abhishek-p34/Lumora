const mongoose = require("mongoose");

const postSchema = new mongoose.Schema(
  {
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    caption: {
      type: String,
      trim: true,
      maxlength: 2200,
      default: "",
    },
    media: [
      {
        url: { type: String, required: true, trim: true },
        publicId: { type: String, trim: true, default: "" },
        mediaType: { type: String, enum: ["image", "video"], required: true },
        altText: { type: String, trim: true, maxlength: 300, default: "" },
      },
    ],
    hashtags: [{ type: String, lowercase: true, trim: true, maxlength: 64 }],
  },
  { timestamps: true }
);

postSchema.pre("validate", function validatePostContent() {
  if (!this.caption && this.media.length === 0) {
    this.invalidate("caption", "A post must include a caption or media.");
  }
});

postSchema.index({ createdAt: -1 });
postSchema.index({ hashtags: 1, createdAt: -1 });

module.exports = mongoose.model("Post", postSchema);
