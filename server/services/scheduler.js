const Job = require("../models/ScheduledMessage");
const messages = require("./messageService");
const publisher = require("../realtime/messagePublisher");

// Claim atomically. After a restart an expired lease can be reclaimed.
async function deliverNext() {
  const now = new Date();
  const job = await Job.findOneAndUpdate({
    $or: [
      { status: "pending", due: { $lte: now } },
      { status: "sending", lease: { $lte: now } },
    ],
  }, { $inc: { attempts: 1 }, $set: { status: "sending", lease: new Date(+now + 60000) } },
  { returnDocument: "after", sort: { due: 1 } });
  if (!job) return false;
  const claim = { _id: job._id, status: "sending", lease: job.lease };
  const conversation = String(job.conversation);
  let result;
  try {
    result = await messages.sendMessage(String(job.sender), conversation, {
      body: job.body, clientMessageId: "scheduled-" + job._id,
    });
  } catch (error) {
    const permanent = error instanceof messages.MessageServiceError && error.status < 500;
    console.warn("Scheduled delivery failed", job._id, error.name, error.status);
    // Leave transient failures leased for one minute before reclaiming the same delivery key.
    if (!permanent && job.attempts < 3) return true;
    await Job.updateOne(claim, { $set: { status: "failed" }, $unset: { lease: 1 } });
    return true;
  }
  await Job.updateOne(claim, {
    $set: { status: "sent", sentAt: result.message.createdAt },
    $unset: { lease: 1, body: 1 },
  });
  if (!result.duplicate) await publisher.publishPersistedMessage(conversation, result.message);
  return true;
}


async function drainDue() {
  for (let count = 0; count < 50; count++) {
    if (!await deliverNext()) break;
  }
}

function startScheduler() {
  async function poll() {
    try {
      await drainDue();
    } catch (error) {
      console.error("Schedule polling failed", error.name);
    }
    setTimeout(poll, 5000).unref();
  }
  void poll();
}

// An external timer can wake an idle web service. Claims are shared with the local poller.
async function runScheduled(req, res) {
  const secret = process.env.SCHEDULER_SECRET;
  if (!secret || secret.length < 32 || req.get("authorization") !== "Bearer " + secret) {
    return res.sendStatus(403);
  }
  await drainDue();
  res.sendStatus(204);
}

module.exports = { deliverNext, startScheduler, runScheduled };
