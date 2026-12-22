const { Schema, model } = require("mongoose");
const schema = new Schema({
  user: { type: Schema.Types.ObjectId, required: true, ref: "User" },
  day: { type: String, required: true },
  mood: { type: String, enum: ["Great", "Good", "Okay", "Low", "Rough"], required: true },
  journal: { type: String, maxlength: 2000, default: "" },
});
schema.index({ user: 1, day: -1 }, { unique: true });
module.exports = model("Mood", schema);
