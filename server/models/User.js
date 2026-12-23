
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    resetDigest: { type: String, select: false, index: true, sparse: true },
    resetExpires: { type: Date, select: false },
    sessionVersion: { type: Number, select: false },
    password: {
      type: String,
      required: true,
      minlength: 8,
      select: false,
    },
    profilePicture: {
      type: String,
      default: "",
    },
    profilePicturePublicId: {
      type: String,
      default: "",
      select: false,
    },
    bio: {
      type: String,
      default: "",
      maxlength: 160,
    },
    wellbeingTrackingEnabled: {
      type: Boolean,
      default: false,
    },
    wellness: {
      allSections: { type: Boolean, default: false },
      goal: { type: Number, default: 60 },
      interval: { type: Number, default: 20 },
      reminders: { type: Boolean, default: true },
      breaks: { type: Boolean, default: true },
      quietStart: { type: String, default: "22:00" },
      quietEnd: { type: String, default: "07:00" },
      quiet: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

// Hash password before saving
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  this.password = await bcrypt.hash(this.password, 12);
});

// Compare passwords
userSchema.methods.comparePassword = async function (password) {
  return bcrypt.compare(password, this.password);
};

const User = mongoose.model("User", userSchema);

module.exports = User;
