const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { verifyToken } = require("../middleware/authMiddleware");

test("email reset consumes the digest once and invalidates the old session", async t => {
  Object.assign(process.env, { CLIENT_URL: "https://example.org/", RESEND_API_KEY: "mock",
    RESET_FROM: "test@example.org", JWT_SECRET: "test-only" });
  const app = express();
  app.use(express.json(), require("../routes/recoveryRoutes"));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise(resolve => server.once("listening", resolve));
  const post = (path, body) => fetch("http://127.0.0.1:" + server.address().port + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const id = "123456789012345678901234";
  let token, stored, hash;
  const original = global.fetch;
  t.mock.method(global, "fetch", async (url, options) => {
    if (url.startsWith("http://127.")) return original(url, options);
    assert.equal(url, "https://api.resend.com/emails");
    assert.ok(JSON.parse(options.body).text.includes("https://example.org/forgot-password#"));
    token = JSON.parse(options.body).text.match(/forgot-password#([a-f0-9]+)/)[1];
    return { ok: true };
  });
  t.mock.method(User, "findOneAndUpdate", async (query, update) => {
    if (query.email) stored = update.$set;
    else {
      if (query.resetDigest !== stored?.resetDigest || query.resetExpires.$gt >= stored.resetExpires) return null;
      assert.equal(update.$inc.sessionVersion, 1);
      assert.equal(update.$unset.resetDigest, 1);
      hash = update.$set.password;
      stored = null;
    }
    return { _id: id };
  });
  t.mock.method(User, "exists", async q => q._id ? q.sessionVersion === 1 : q.resetDigest === stored?.resetDigest);
  const log = t.mock.method(console, "error", () => {});
  process.env.RESET_FROM = " ";
  assert.equal((await post("/forgot-password", { email: "member@example.org" })).status, 503);
  assert.deepEqual(log.mock.calls[0].arguments, ["Password reset configuration:", "missing RESET_FROM"]);
  process.env.RESET_FROM = "test@example.org";
  assert.equal((await post("/forgot-password", { email: "member@example.org" })).status, 202);
  assert.ok(token && stored.resetDigest !== token && stored.resetExpires > new Date());
  const payload = { token, password: "new-test-password" };
  assert.equal((await post("/reset-password", payload)).status, 200);
  assert.ok(await bcrypt.compare(payload.password, hash));
  assert.equal((await post("/reset-password", payload)).status, 400);
  await assert.rejects(verifyToken(jwt.sign({ id }, process.env.JWT_SECRET)));
  assert.equal((await verifyToken(jwt.sign({ id, version: 1 }, process.env.JWT_SECRET))).userId, id);
});
