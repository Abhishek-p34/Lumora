const mongoose = require("mongoose");

const participantReadStateSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    lastReadMessageId: { type: mongoose.Schema.Types.ObjectId, ref: "Message", default: null },
    lastReadAt: { type: Date, default: null },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
    ],
    isGroup: {
      type: Boolean,
      default: false,
    },
    directKey: {
      type: String,
      trim: true,
      default: undefined,
    },
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    lastMessageAt: {
      type: Date,
      default: null,
    },
    participantReadStates: {
      type: [participantReadStateSchema],
      default: [],
    },
  },
  { timestamps: true }
);

conversationSchema.path("participants").validate(
  (participants) => participants.length >= 2 && new Set(participants.map(String)).size === participants.length,
  "A conversation must have at least two unique participants."
);

conversationSchema.index({ participants: 1, lastMessageAt: -1 });
conversationSchema.index(
  { directKey: 1 },
  {
    unique: true,
    partialFilterExpression: { isGroup: false, directKey: { $type: "string" } },
  }
);

module.exports = mongoose.models.Conversation || mongoose.model("Conversation", conversationSchema);
