import test from "node:test";
import assert from "node:assert/strict";
import { removeSpecs } from "../spec-board-app/mods/spec-board/batch.js";

const specs = [{ slug: "a" }, { slug: "b" }, { slug: "c" }];

test("a failure does not stop the other deletes", async () => {
  const got = await removeSpecs(specs, {
    remove: async (s) => { if (s.slug === "b") throw new Error("locked"); },
    stillHere: () => true,
  });
  assert.deepEqual(got.done.map((s) => s.slug), ["a", "c"]);
  assert.deepEqual(got.failed.map((f) => [f.spec.slug, f.error.message]), [["b", "locked"]]);
  assert.equal(got.stopped, false);
});

test("a change of the folder or machine stops before the next delete", async () => {
  let here = true;
  const removed = [];
  const got = await removeSpecs(specs, {
    remove: async (s) => { removed.push(s.slug); here = false; },
    stillHere: () => here,
  });
  assert.deepEqual(removed, ["a"]);
  assert.equal(got.stopped, true);
});
