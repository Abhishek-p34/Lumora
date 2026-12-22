const Activity = require("../models/Activity");
let io;
function configureActivity(server) { io = server; }
function changed(recipient) {
  io?.to("user:" + recipient).emit("activity:changed");
}
async function notify({ recipient, actor, type, event, post, conversation }) {
  if (!recipient || !actor || String(recipient) === String(actor)) return;
  try {
    const result = await Activity.updateOne({ recipient, type, event },
      { $setOnInsert: { actor, post, conversation } }, { upsert: true });
    if (result.upsertedCount) changed(recipient);
  } catch (error) {
    // Do not make clients retry an already completed action.
    if (error.code !== 11000) console.warn("Activity could not be recorded", error.name);
  }
}
module.exports = { configureActivity, notify, changed };
