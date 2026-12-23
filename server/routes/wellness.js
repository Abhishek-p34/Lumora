const { Types } = require("mongoose");
const router = require("express").Router();
const User = require("../models/User");
const Session = require("../models/WellbeingSession");
const Mood = require("../models/Mood");

const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const number = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
const fail = (res, message) => res.status(400).json({ message });

router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/settings", async (req, res) => {
  const user = await User.findById(req.auth.userId).select("wellness wellbeingTrackingEnabled");
  res.json({ settings: { ...user.wellness.toObject(), tracking: user.wellbeingTrackingEnabled } });
});
router.put("/settings", async (req, res) => {
  const { tracking, allSections, goal, interval, reminders, breaks, quietStart, quietEnd, quiet } = req.body || {};
  if (![tracking, allSections, reminders, breaks, quiet].every((v) => typeof v === "boolean") ||
      !number(goal, 1440) || !number(interval, 180) ||
      ![quietStart, quietEnd].every((v) => typeof v === "string" && time.test(v)) ||
      (quiet && quietStart === quietEnd)) return fail(res, "Check usage goals, intervals and quiet hours.");
  await User.updateOne({ _id: req.auth.userId }, { $set: {
    wellbeingTrackingEnabled: tracking,
    wellness: { allSections, goal, interval, reminders, breaks, quietStart, quietEnd, quiet },
  } });
  res.json({ success: true });
});

router.get("/week", async (req, res) => {
  const zone = req.query.zone || "UTC";
  if (typeof zone !== "string") return fail(res, "Invalid time zone.");
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); }
  catch { return fail(res, "Invalid time zone."); }
  const rows = await Session.aggregate([
    { $match: { user: new Types.ObjectId(req.auth.userId), startedAt: { $gte: new Date(Date.now() - 8 * 86400000) } } },
    { $group: {
      _id: { day: { $dateToString: { format: "%Y-%m-%d", date: "$startedAt", timezone: zone } }, feature: "$feature" },
      seconds: { $sum: "$durationSeconds" },
    } },
  ]);
  res.json({ rows: rows.map(({ _id, seconds }) => ({ ..._id, seconds })) });
});

router.get("/moods", async (req, res) => {
  const history = await Mood.find({ user: req.auth.userId }).sort({ day: -1 }).limit(30).select("day mood journal");
  res.json({ history });
});
router.put("/moods", async (req, res) => {
  const { day, mood, journal = "" } = req.body || {};
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day ||
      !Mood.schema.path("mood").enumValues.includes(mood) ||
      typeof journal !== "string" || journal.length > 2000) return fail(res, "Invalid check-in.");
  const entry = await Mood.findOneAndUpdate({ user: req.auth.userId, day },
    { $set: { mood, journal: journal.trim() } }, { returnDocument: "after", upsert: true, runValidators: true });
  res.json({ entry });
});
router.use((_error, _req, res, _next) => {
  res.status(500).json({ message: "Could not update wellbeing data." });
});
module.exports = router;
