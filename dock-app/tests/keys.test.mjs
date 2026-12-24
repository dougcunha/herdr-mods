import test from "node:test";
import assert from "node:assert/strict";
import { actionOf } from "../mods/files-md/keys.js";
import { stepRow } from "../mods/files-md/tree.js";

const key = (name, modifiers = {}, key_char) => ({ key: name, modifiers, key_char });

test("the arrows and the yazi letters do the same", () => {
  for (const [arrow, letter] of [["down", "j"], ["up", "k"], ["left", "h"], ["right", "l"]]) assert.deepEqual(actionOf(key(arrow)), actionOf(key(letter)));
});

test("g goes to the top only as a quick second g, and G goes to the end", () => {
  assert.equal(actionOf(key("g"), null, 1000), null);
  assert.ok(actionOf(key("g"), { key: "g", at: 900 }, 1000)[1] < -1000);
  assert.equal(actionOf(key("g"), { key: "g", at: 100 }, 1000), null);
  assert.equal(actionOf(key("g"), { key: "j", at: 900 }, 1000), null);
  assert.ok(actionOf(key("g", { shift: true }))[1] > 1000);
});

test("a chord of the app is not a key of the panel, but / counts with any modifier that types it", () => {
  assert.equal(actionOf(key("j", { alt: true })), null);
  assert.equal(actionOf(key("j", { control: true })), null);
  assert.deepEqual(actionOf(key("7", { shift: true }, "/")), ["filter"]);
  assert.deepEqual(actionOf(key("q", { control: true, alt: true }, "/")), ["filter"]);
});

test("a step stops at the ends and starts from the nearest folder on the screen", () => {
  const rows = ["a", "a/b", "c"].map((path) => ({ path }));
  assert.equal(stepRow(rows, "a", 1).path, "a/b");
  assert.equal(stepRow(rows, "c", 10).path, "c");
  assert.equal(stepRow(rows, "a", -10).path, "a");
  assert.equal(stepRow(rows, null, 1).path, "a");
  assert.equal(stepRow(rows, null, -1).path, "c");
  assert.equal(stepRow(rows, "a/b/closed/x", 1).path, "c");
  assert.equal(stepRow([], "a", 1), null);
});
