import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("accounts.js is the same file as agent-accounts.js of issues", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  assert.equal(read("handoff-app/mods/handoff/accounts.js"), read("issues-app/mods/issues/agent-accounts.js"));
});
