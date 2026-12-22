const mongoose = require("mongoose");

const WELLBEING_FEATURES = ["home", "explore", "messages", "profile"];

const wellbeingSessionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    feature: {
      type: String,
      enum: WELLBEING_FEATURES,
      required: true,
    },
    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    durationSeconds: {
      type: Number,
      required: true,
      min: 1,
      max: 3600,
      validate: Number.isInteger,
    },
  },
  { timestamps: true }
);

wellbeingSessionSchema.index({ user: 1, startedAt: -1 });

module.exports = mongoose.model("WellbeingSession", wellbeingSessionSchema);
module.exports.WELLBEING_FEATURES = WELLBEING_FEATURES;
