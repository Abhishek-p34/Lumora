const { Types } = require("mongoose");
const User = require("../models/User");
const WellbeingSession = require("../models/WellbeingSession");
const { WELLBEING_FEATURES } = require("../models/WellbeingSession");

const getRequestBody = (body) =>
  body && typeof body === "object" && !Array.isArray(body) ? body : {};

exports.getPreferences = async (req, res) => {
  try {
    const user = await User.findById(req.auth.userId).select("wellbeingTrackingEnabled wellness");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    return res.status(200).json({
      success: true,
      preferences: { trackingEnabled: user.wellbeingTrackingEnabled },
    });
  } catch (error) {
    console.error("Wellbeing preference read failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not load preferences" });
  }
};

exports.updatePreferences = async (req, res) => {
  const { trackingEnabled } = getRequestBody(req.body);
  if (typeof trackingEnabled !== "boolean") {
    return res.status(400).json({
      success: false,
      message: "trackingEnabled must be true or false",
    });
  }

  try {
    const user = await User.findByIdAndUpdate(
      req.auth.userId,
      { $set: { wellbeingTrackingEnabled: trackingEnabled } },
      { returnDocument: "after", runValidators: true, select: "wellbeingTrackingEnabled" }
    );
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    return res.status(200).json({
      success: true,
      preferences: { trackingEnabled: user.wellbeingTrackingEnabled },
    });
  } catch (error) {
    console.error("Wellbeing preference update failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not update preferences" });
  }
};

exports.createSession = async (req, res) => {
  const { feature, durationSeconds, startedAt } = getRequestBody(req.body);
  const startTime = startedAt === undefined ? new Date() : new Date(startedAt);

  if (!WELLBEING_FEATURES.includes(feature)) {
    return res.status(400).json({ success: false, message: "Unknown feature category" });
  }

  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 3600) {
    return res.status(400).json({
      success: false,
      message: "durationSeconds must be an integer between 1 and 3600",
    });
  }

  const now = Date.now();
  if (
    Number.isNaN(startTime.getTime()) ||
    startTime.getTime() > now ||
    startTime.getTime() < now - 24 * 60 * 60 * 1000
  ) {
    return res.status(400).json({ success: false, message: "startedAt must be within the last 24 hours" });
  }

  try {
    const user = await User.findById(req.auth.userId).select("wellbeingTrackingEnabled wellness");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    if (!user.wellbeingTrackingEnabled || (feature !== "home" && !user.wellness?.allSections)) {
      return res.status(403).json({
        success: false,
        message: "Enable wellbeing tracking before recording sessions",
      });
    }

    const session = await WellbeingSession.create({
      user: req.auth.userId,
      feature,
      durationSeconds,
      startedAt: startTime,
    });

    return res.status(201).json({ success: true, session });
  } catch (error) {
    console.error("Wellbeing session creation failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not record session" });
  }
};

exports.listSessions = async (req, res) => {
  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 50;

  try {
    const sessions = await WellbeingSession.find({ user: req.auth.userId })
      .sort({ startedAt: -1 })
      .limit(limit)
      .select("feature startedAt durationSeconds createdAt");

    return res.status(200).json({ success: true, sessions });
  } catch (error) {
    console.error("Wellbeing sessions read failed:", error?.name || "UnknownError");
    return res.status(500).json({ success: false, message: "Could not load sessions" });
  }
};

exports.getSummary = async (req, res) => {
  const now = Date.now();
  const day = 86400000;
  try {
    const [totals] = await WellbeingSession.aggregate([
      { $match: {
        user: new Types.ObjectId(req.auth.userId),
        feature: "home",
        startedAt: { $gte: new Date(now - 7 * day), $lte: new Date(now) },
      } },
      { $group: {
        _id: null,
        week: { $sum: "$durationSeconds" },
        day: { $sum: { $cond: [
          { $gte: ["$startedAt", new Date(now - day)] }, "$durationSeconds", 0,
        ] } },
      } },
    ]);
    return res.json({ success: true, day: totals?.day ?? 0, week: totals?.week ?? 0 });
  } catch {
    return res.status(500).json({ success: false, message: "Could not load screen time" });
  }
};
