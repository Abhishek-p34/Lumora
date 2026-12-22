import test from "node:test";
import assert from "node:assert/strict";
import { applyMessageMutation, getMenuPosition, getMessageActions, mergeMessages, REACTION_EMOJIS } from "../src/services/messageState.js";

test("realtime edits replace the message and duplicate delivery stays deduplicated", () => {
  const original = { _id: "message-1", body: "before", createdAt: "2026-01-01T00:00:00.000Z" };
  const unchanged = { _id: "message-2", body: "keep", createdAt: "2026-01-02T00:00:00.000Z" };
  const edited = { ...original, body: "after", editedAt: "2026-01-03T00:00:00.000Z" };

  const once = applyMessageMutation([original, unchanged], { message: edited });
  const twice = applyMessageMutation(once, { message: edited });

  assert.deepEqual(once.map(({ _id }) => _id), ["message-1", "message-2"]);
  assert.equal(twice.length, 2);
  assert.equal(twice[0].body, "after");
  assert.equal(twice[0].editedAt, edited.editedAt);
});

test("realtime deletion replaces the matching message with its tombstone", () => {
  const original = { _id: "message-1", body: "remove me", createdAt: "2026-01-01T00:00:00.000Z" };
  const tombstone = { ...original, body: "", deletedForEveryoneAt: "2026-01-03T00:00:00.000Z" };

  const messages = mergeMessages([original], [{ _id: "message-2", body: "another" }]);
  const updated = applyMessageMutation(messages, { message: tombstone });

  assert.equal(updated.length, 2);
  assert.equal(updated.find(({ _id }) => _id === "message-1").deletedForEveryoneAt, tombstone.deletedForEveryoneAt);
  assert.equal(updated.find(({ _id }) => _id === "message-1").body, "");
});

test("context actions protect other people's messages and reaction choices are stable", () => {
  assert.deepEqual(getMessageActions(true), ["edit", "delete"]);
  assert.deepEqual(getMessageActions(false), ["reply", "react", "copy", "translate"]);
  assert.deepEqual(REACTION_EMOJIS, ["👍", "❤️", "😂", "😮", "😢", "🙏"]);
});

test("context menu position stays inside the viewport", () => {
  assert.deepEqual(getMenuPosition(390, 890, 400, 900, 180, 160), { left: 212, top: 732 });
  assert.deepEqual(getMenuPosition(1, 1, 400, 900, 180, 160), { left: 8, top: 8 });
});
