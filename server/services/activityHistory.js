const Follow = require("../models/Follow");
const Like = require("../models/Like");
const Comment = require("../models/Comment");
const Post = require("../models/Post");
const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const Activity = require("../models/Activity");

// Read the original events so accounts created before Activity have history.
async function recentEvents(recipient) {
  const [posts, threads] = await Promise.all([
    Post.distinct("_id", { author: recipient }),
    Conversation.distinct("_id", { participants: recipient }),
  ]);
  const recent = (model, filter, fields) => model.find(filter).select(fields + " createdAt")
    .sort({ createdAt: -1 }).limit(60).lean();
  const [follows, likes, comments, messages] = await Promise.all([
    recent(Follow, { following: recipient }, "follower"),
    recent(Like, { post: { $in: posts }, user: { $ne: recipient } }, "user post"),
    recent(Comment, { post: { $in: posts }, author: { $ne: recipient } }, "author post"),
    recent(Message, { conversation: { $in: threads }, sender: { $ne: recipient }, deletedForEveryoneAt: null }, "sender conversation"),
  ]);
  function events(rows, type, field) {
    return rows.filter((row) => row[field] && row.createdAt && String(row[field]) !== String(recipient))
      .map((row) => ({
        recipient, type, event: row._id, actor: row[field], createdAt: row.createdAt,
        post: row.post, conversation: row.conversation, read: true,
      }));
  }
  return [...events(follows, "follow", "follower"), ...events(likes, "like", "user"),
    ...events(comments, "comment", "author"), ...events(messages, "message", "sender")];
}

async function restoreHistory(recipient) {
  const events = await recentEvents(recipient);
  // Give in-flight live notifications priority over recovered history.
  const past = events.filter((row) => +row.createdAt < Date.now() - 30000);
  if (!past.length) return;
  const existing = await Activity.find({ recipient, event: { $in: past.map((row) => row.event) } })
    .select("event").lean();
  const seen = new Set(existing.map((row) => String(row.event)));
  const operations = past.filter((row) => !seen.has(String(row.event))).map((row) => ({
    updateOne: {
      filter: { recipient, type: row.type, event: row.event },
      update: { $setOnInsert: row }, upsert: true, timestamps: false,
    },
  }));
  if (operations.length) await Activity.bulkWrite(operations, { ordered: false });
}

module.exports = { recentEvents, restoreHistory };
