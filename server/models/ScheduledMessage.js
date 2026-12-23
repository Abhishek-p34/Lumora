const { Schema, model } = require("mongoose");

const schema = new Schema({
  sender: { type: Schema.Types.ObjectId, ref: "User", required: true },
  conversation: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
  body: { type: String, required: true, maxlength: 5000, trim: true },
  due: { type: Date, required: true },
  status: { type: String, enum: ["pending", "sending", "sent", "failed"], default: "pending" },
  lease: Date,
  attempts: { type: Number, default: 0 },
  sentAt: Date,
}, { timestamps: true });

schema.index({ status: 1, due: 1 });
schema.index({ sender: 1, conversation: 1, due: 1 });
module.exports = model("ScheduledMessage", schema);
