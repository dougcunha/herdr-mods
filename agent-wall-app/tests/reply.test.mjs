// Run with node --test agent-wall-app/tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { canReply, sendReply, withoutEnter } from "../mods/agent-wall/reply.js";

test("a reply goes to done, idle, working and waiting agents only", () => {
  assert.deepEqual(["done", "idle", "working", "waiting", "blocked"].map((status) => canReply({ status })), [true, true, true, true, false]);
  assert.equal(canReply({ status: "idle", offline: true }), false);
});

test("enter: takes out only the new line of the key, reported before or after", () => {
  assert.equal(withoutEnter("hi\n", 3, "hi\n", "hi"), "hi"); // the field reported the change first
  assert.equal(withoutEnter("hi\n", 3, "hi", "h"), "hi"); // the field reports it later
  assert.equal(withoutEnter("one\n two", 4, "one two", "one tw"), "one two"); // the cursor is in the middle
  assert.equal(withoutEnter("a\nb", 3, "a\nb", "a\n"), "a\nb"); // no new line was written
  assert.equal(withoutEnter("a\n\nb", 3, "a\nb", "a\n"), "a\nb"); // a blank line that the person wrote stays
});

test("send: keeps lines and a dash at the start; sends nothing when empty", async () => {
  const calls = [], exec = async (...args) => { calls.push(args); return { code: 0 }; };
  assert.equal(await sendReply(exec, "t1", "-a\nb\n"), null);
  assert.deepEqual(calls[0].slice(0, 2), ["hc", ["send", "t1", "--", "-a\nb"]]);
  assert.ok(calls[0][2].timeout > 60000);
  assert.equal(typeof (await sendReply(exec, "t1", " \n ")), "string");
  assert.equal(calls.length, 1);
});

test("send: tells why it did not work", async () => {
  assert.match(await sendReply(async () => ({ code: 9 }), "t1", "x"), /asks something/);
  assert.match(await sendReply(async () => ({ code: 3, stderr: '{"error":{"message":"t1 is gone"}}' }), "t1", "x"), /t1 is gone/);
  assert.match(await sendReply(async () => { throw new Error("timeout"); }, "t1", "x"), /before you send it again/);
});
