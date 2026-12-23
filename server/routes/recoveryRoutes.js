const router = require("express").Router();
const { randomBytes, createHash } = require("node:crypto");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { disconnectUser } = require("../realtime/messagePublisher");
const { normalizeEmail, isValidEmail, isValidPassword } = require("../utils/authValidation");

const minute = 60000;
const digest = token => createHash("sha256").update(token).digest("hex");

async function sendLink(email, origin, apiKey, from) {
  const token = randomBytes(32).toString("hex");
  const resetDigest = digest(token);
  // Claim a one-minute cooldown atomically, including concurrent requests.
  const user = await User.findOneAndUpdate({
    email, $or: [{ resetExpires: null }, { resetExpires: { $lte: new Date(Date.now() + 14 * minute) } }],
  }, { $set: { resetDigest, resetExpires: new Date(Date.now() + 15 * minute) } });
  if (!user) return;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      from, to: [email], subject: "Reset your Lumora password",
      text: "Choose a new password within 15 minutes:\n" + origin + "/forgot-password#" + token +
        "\n\nIf you didn't request this, ignore this email.",
    }),
  });
  if (!response.ok) console.error("Reset email rejected", response.status);
}

router.post("/forgot-password", (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!isValidEmail(email)) return res.status(400).json({ message: "Enter a valid email." });
  const origin = process.env.CLIENT_URL?.trim().replace(/\/$/, "");
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESET_FROM?.trim();
  const issues = [];
  if (!apiKey) issues.push("missing RESEND_API_KEY");
  if (!from) issues.push("missing RESET_FROM");
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(origin || "")) issues.push("invalid CLIENT_URL");
  if (issues.length) {
    console.error("Password reset configuration:", issues.join(", "));
    return res.status(503).json({ message: "Password reset email is unavailable." });
  }
  res.status(202).json({ message: "If this account exists, check your inbox for a link valid for 15 minutes." });
  void sendLink(email, origin, apiKey, from).catch(() => console.error("Reset email failed"));
});

router.post("/reset-password", async (req, res) => {
  const { token, password } = req.body || {};
  const invalid = () => res.status(400).json({ message: "Link invalid or expired. Request a new link." });
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return invalid();
  if (!isValidPassword(password)) return res.status(400).json({ message: "Use at least 8 characters and at most 72 bytes." });
  try {
    const resetDigest = digest(token);
    if (!await User.exists({ resetDigest, resetExpires: { $gt: new Date() } })) return invalid();
    const hash = await bcrypt.hash(password, 12);
    const user = await User.findOneAndUpdate({ resetDigest, resetExpires: { $gt: new Date() } }, {
      $set: { password: hash }, $unset: { resetDigest: 1, resetExpires: 1 }, $inc: { sessionVersion: 1 },
    });
    if (!user) return invalid();
    disconnectUser(user._id);
    res.json({ message: "Password changed. Sign in with your new password." });
  } catch {
    res.status(503).json({ message: "Could not reset password. Try again later." });
  }
});

module.exports = router;
