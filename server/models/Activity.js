const { Schema, model } = require("mongoose");
const schema = new Schema({
  recipient: { type: Schema.Types.ObjectId, required: true, ref: "User" },
  actor: { type: Schema.Types.ObjectId, required: true, ref: "User" },
  type: { type: String, required: true, enum: ["follow", "like", "comment", "message"] },
  event: { type: Schema.Types.ObjectId, required: true },
  post: { type: Schema.Types.ObjectId, ref: "Post" },
  conversation: { type: Schema.Types.ObjectId, ref: "Conversation" },
  read: { type: Boolean, default: false },
}, { timestamps: true });
schema.index({ recipient: 1, type: 1, event: 1 }, { unique: true });
schema.index({ recipient: 1, createdAt: -1, _id: -1 });
schema.index({ recipient: 1, read: 1 });
module.exports = model("Activity", schema);
