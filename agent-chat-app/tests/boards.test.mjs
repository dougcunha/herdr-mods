import test from "node:test";
import assert from "node:assert/strict";
import { destination, absoluteRemote } from "../mods/agent-chat/helper/remote.mjs";

test("SSH runs only for the registered, connected destination, including on resume", () => {
  const m = { name: "dev", target: "devbox", id: "original", state: "connected" };
  const old = destination([m], "dev");
  assert.equal(old.target, "devbox");
  assert.throws(() => destination([], "dev"));
  for (const change of [{ via: true }, { target: "-bad" }, { target: "new" }, { id: "other" }, { state: "unreachable" }]) {
    assert.throws(() => destination([{ ...m, ...change }], "dev", old));
  }
  for (const path of ["/home/user/My Project", "D:\\MyProjects\\example"]) assert.ok(absoluteRemote(path));
  for (const path of ["relative", "C:relative", "", null, "/a\nb"]) assert.ok(!absoluteRemote(path));
});
