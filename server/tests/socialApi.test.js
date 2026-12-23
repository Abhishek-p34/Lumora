const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Post = require("../models/Post");
const Comment = require("../models/Comment");
const Like = require("../models/Like");
const Follow = require("../models/Follow");
const Session = require("../models/WellbeingSession");
const Story = require("../models/Story");
const Job = require("../models/ScheduledMessage");
const Conversation = require("../models/Conversation");
const Mood = require("../models/Mood");
const Activity = require("../models/Activity");
const { restoreHistory } = require("../services/activityHistory");
const { notify, configureActivity } = require("../services/activity");

const id = "123456789012345678901234";
const postId = "abcdefabcdefabcdefabcdef";
let server, base, token;

before(async (t) => {
  t.mock.method(User, "exists", async () => true);
  process.env.JWT_SECRET = "local-test-only";
  token = jwt.sign({ id }, process.env.JWT_SECRET);
  const app = express();
  app.use(express.json());
  app.use("/stories", require("../routes/storyRoutes"));
  app.use("/activity", require("../routes/activityRoutes"));
  app.use("/schedules/:conversation", require("../routes/scheduleRoutes"));
  for (const name of ["auth", "user", "post", "wellbeing"]) {
    const path = ["user", "post"].includes(name) ? name + "s" : name;
    app.use("/" + path, require("../routes/" + name + "Routes"));
  }
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = "http://127.0.0.1:" + server.address().port;
});

after(() => server.close());

test("activity history restores missed interactions without overwriting unread or self events", async (t) => {
  const createdAt = new Date(Date.now() - 60000);
  t.mock.method(Post, "distinct", async () => [postId]);
  t.mock.method(Conversation, "distinct", async () => []);
  function query(rows) {
    return { select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => rows };
  }
  t.mock.method(Follow, "find", () => query([{ _id: "existing", follower: postId, createdAt }]));
  t.mock.method(Like, "find", () => query([{ _id: "own", user: id, createdAt }]));
  t.mock.method(Comment, "find", () => query([{ _id: "missing", post: postId, author: postId, createdAt }]));
  t.mock.method(require("../models/Message"), "find", () => query([]));
  t.mock.method(Activity, "find", () => query([{ event: "existing" }]));
  const write = t.mock.method(Activity, "bulkWrite", async () => ({}));
  await restoreHistory(id);
  const operations = write.mock.calls[0].arguments[0];
  assert.equal(operations.length, 1);
  const { filter, update } = operations[0].updateOne;
  assert.deepEqual(filter, { recipient: id, type: "comment", event: "missing" });
  assert.equal(update.$setOnInsert.read, true);
  assert.equal(update.$setOnInsert.createdAt, createdAt);
});

test("activity skips self notifications and only broadcasts a newly inserted event", async (t) => {
  const emitted = [];
  configureActivity({ to: (room) => ({ emit: (name) => emitted.push([room, name]) }) });
  t.after(() => configureActivity(null));
  let inserted = false;
  const write = t.mock.method(Activity, "updateOne", async () => {
    const upsertedCount = inserted ? 0 : 1;
    inserted = true;
    return { upsertedCount };
  });
  const event = { type: "like", actor: postId, recipient: id, event: postId, post: postId };
  await notify({ ...event, actor: id });
  assert.equal(write.mock.callCount(), 0);
  await notify(event);
  await notify(event);
  assert.deepEqual(write.mock.calls[0].arguments[0], { recipient: id, type: "like", event: postId });
  assert.deepEqual(emitted, [["user:" + id, "activity:changed"]]);
});

test("activity list, unread counts and read updates are scoped to the signed-in account", async (t) => {
  const count = t.mock.method(Activity, "countDocuments", async () => 2);
  const list = t.mock.method(Activity, "find", () => ({
    sort() { return this; }, limit() { return this; }, select() { return this; },
    populate() { return this; }, lean: async () => [],
  }));
  const update = t.mock.method(Activity, "updateMany", async () => ({ modifiedCount: 1 }));
  const result = await request("/activity?recipient=" + postId);
  assert.equal(result.data.unread, 2);
  assert.deepEqual(count.mock.calls[0].arguments[0], { recipient: id, read: false });
  assert.deepEqual(list.mock.calls[0].arguments[0], { recipient: id });
  assert.equal((await request("/activity/" + postId + "/read", "PATCH")).status, 200);
  assert.equal((await request("/activity/all/read", "PATCH")).status, 200);
  assert.deepEqual(update.mock.calls[0].arguments[0], { recipient: id, read: false, _id: postId });
  assert.deepEqual(update.mock.calls[1].arguments[0], { recipient: id, read: false });
});

test("pending schedules require a future time and are scoped to sender and conversation", async (t) => {
  t.mock.method(Conversation, "findOne", async () => ({ _id: postId }));
  const path = "/schedules/" + postId;
  const payload = { body: "Hello", due: new Date(Date.now() + 3600000).toISOString() };
  assert.equal((await request(path, "POST", { ...payload, due: "2020-01-01" })).status, 400);
  const create = t.mock.method(Job, "create", async (fields) => new Job(fields));
  assert.equal((await request(path, "POST", payload)).data.job.status, "pending");
  assert.equal(create.mock.calls[0].arguments[0].sender, id);
  const update = t.mock.method(Job, "findOneAndUpdate", async () => null);
  const cancel = t.mock.method(Job, "findOneAndDelete", async () => ({}));
  assert.equal((await request(path + "/" + id, "PATCH", payload)).status, 409);
  assert.equal((await request(path + "/" + id + "/retry", "POST")).status, 409);
  assert.equal((await request(path + "/" + id, "DELETE")).status, 200);
  assert.deepEqual(update.mock.calls[0].arguments[0], { sender: id, conversation: postId, _id: id, status: "pending" });
  assert.equal(update.mock.calls[1].arguments[0].status, "failed");
  assert.deepEqual(cancel.mock.calls[0].arguments[0].status.$in, ["pending", "failed"]);
});

test("wellbeing validates preferences and stores a single daily check-in per account", async (t) => {
  const user = new User();
  t.mock.method(User, "findById", () => ({ select: async () => user }));
  const { data } = await request("/wellbeing/settings");
  assert.equal(data.settings.allSections, false);
  assert.equal((await request("/wellbeing/settings", "PUT", { ...data.settings, goal: -1 })).status, 400);
  t.mock.method(User, "updateOne", async () => ({}));
  assert.equal((await request("/wellbeing/settings", "PUT", data.settings)).status, 200);
  const save = t.mock.method(Mood, "findOneAndUpdate", async () => ({}));
  const entry = { day: "2026-12-22", mood: "Good", journal: "A walk" };
  assert.equal((await request("/wellbeing/moods", "PUT", entry)).status, 200);
  assert.deepEqual(save.mock.calls[0].arguments[0], { user: id, day: entry.day });
  assert.equal((await request("/wellbeing/moods", "PUT", { ...entry, mood: "unknown" })).status, 400);
});

test("story upload validates the photo and assigns a 24-hour lifetime", async (t) => {
  assert.equal((await request("/stories", "POST", {})).status, 400);
  const create = t.mock.method(Story, "create", async (fields) => new Story(fields));
  const form = new FormData();
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  form.append("image", new Blob([image], { type: "image/png" }), "test.png");
  form.append("caption", " Hello ");
  const start = Date.now();
  const response = await fetch(base + "/stories", {
    method: "POST", headers: { Authorization: "Bearer " + token }, body: form,
  });
  assert.equal(response.status, 201);
  const saved = await create.mock.calls[0].result;
  await saved.validate();
  assert.equal(saved.caption, "Hello");
  assert.equal(String(saved.author), id);
  assert.ok(saved.expiresAt.getTime() >= start + 86400000);
  assert.ok(saved.expiresAt.getTime() <= Date.now() + 86400000);
});

test("story listing and photo lookup both filter by following and expiry", async (t) => {
  const start = Date.now();
  t.mock.method(Follow, "distinct", async () => [postId]);
  const list = t.mock.method(Story, "find", () => ({
    select() { return this; }, populate() { return this; }, sort() { return this; },
    limit() { return this; }, lean: async () => [],
  }));
  const lookup = t.mock.method(Story, "findOne", () => ({ select: async () => null }));
  assert.deepEqual((await request("/stories")).data.stories, []);
  assert.equal((await request("/stories/" + id + "/image")).status, 404);
  for (const query of [list, lookup]) {
    const filter = query.mock.calls[0].arguments[0];
    assert.deepEqual(filter.author.$in, [id, postId]);
    assert.ok(filter.expiresAt.$gt.getTime() >= start);
  }
});

async function request(path, method = "GET", body) {
  const response = await fetch(base + path, {
    method,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test("incomplete registration and empty posts return validation errors", async () => {
  assert.equal((await request("/auth/register", "POST", {})).status, 400);
  assert.equal((await request("/posts", "POST", { caption: " " })).status, 400);
});

test("profile grid filters posts by author and rejects invalid IDs", async (t) => {
  assert.equal((await request("/posts/explore?author=abc")).status, 400);
  const find = t.mock.method(Post, "find", () => ({
    sort() { return this; }, limit() { return this; }, populate() { return this; },
    lean: async () => [],
  }));
  const result = await request("/posts/explore?author=" + id);
  assert.deepEqual(result.data.posts, []);
  assert.deepEqual(find.mock.calls[0].arguments[0], { author: id });
});

test("own profile includes counts for both follow directions", async (t) => {
  t.mock.method(User, "findById", () => ({
    select: () => ({ lean: async () => ({ _id: id }) }),
  }));
  t.mock.method(Follow, "countDocuments", async (filter) => filter.following === id ? 3 : 5);
  const { data } = await request("/users/me");
  assert.equal(data.user.followersCount, 3);
  assert.equal(data.user.followingCount, 5);
});

test("post removal cleans up both interaction collections only after a matching deletion", async (t) => {
  let post = null;
  const remove = t.mock.method(Post, "findOneAndDelete", async () => post);
  const likes = t.mock.method(Like, "deleteMany", async () => ({}));
  const comments = t.mock.method(Comment, "deleteMany", async () => ({}));
  const path = "/posts/" + postId;
  assert.equal((await request(path, "DELETE")).status, 404);
  post = { _id: postId, media: [] };
  assert.equal((await request(path, "DELETE")).status, 200);
  assert.deepEqual(remove.mock.calls[1].arguments[0], { _id: postId, author: id });
  for (const operation of [likes, comments]) {
    assert.equal(operation.mock.callCount(), 1);
    assert.deepEqual(operation.mock.calls[0].arguments[0], { post: postId });
  }
});

test("screen time respects opt-out and returns zero totals for new accounts", async (t) => {
  t.mock.method(User, "findById", () => ({ select: async () => ({ wellbeingTrackingEnabled: false }) }));
  const result = await request("/wellbeing/sessions", "POST", { feature: "home", durationSeconds: 20 });
  assert.equal(result.status, 403);
  const aggregate = t.mock.method(Session, "aggregate", async () => []);
  const { data } = await request("/wellbeing/summary");
  assert.deepEqual(data, { success: true, day: 0, week: 0 });
  assert.equal(String(aggregate.mock.calls[0].arguments[0][0].$match.user), id);
});
