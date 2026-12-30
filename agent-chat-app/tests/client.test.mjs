import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../mods/agent-chat/client.js", import.meta.url), "utf8")
  .replace(/^import .* from "herdr";/m, "")
  .replace(/^export /gm, "");

function panel() {
  let port = 51001, launches = 0, drop = false;
  const calls = [];
  const createHelper = runInNewContext(source + "\ncreateHelper", {
    appHome: () => "/app",
    readTextFile: async () => JSON.stringify({ port, protocol: 2, token: "test" }),
    exec: async () => {
      launches++;
      port = 51003;
      return { code: 0, stdout: "PID 123" };
    },
    fetch: async (url, options) => {
      const endpoint = new URL(url);
      const { method } = JSON.parse(options.body);
      if (method) calls.push([Number(endpoint.port), method]);
      if (Number(endpoint.port) !== port || (method && drop)) throw Error("connection lost");
      return { ok: true, json: async () => ({ ok: true, protocol: 2, result: "ok" }) };
    },
  });
  const client = createHelper({ data: "agent-chat", server: "server.mjs" });
  return {
    calls, launches: () => launches, changePort: next => { port = next; },
    loseResponse: () => { drop = true; },
    rpc: method => client.rpc({ sleep: async () => {} }, method),
  };
}

for (const method of ["attach", "release"]) {
  test(method + " uses the new helper port on the first click after a restart", async () => {
    const p = panel();
    await p.rpc("sync");
    p.changePort(51002);
    assert.equal(await p.rpc(method), "ok");
    await p.rpc("sync");
    assert.deepEqual(p.calls, [[51001, "sync"], [51002, method], [51002, "sync"]]);
    assert.equal(p.launches(), 0);
  });
}

test("an idle helper is restarted before a handoff", async () => {
  const p = panel();
  await p.rpc("sync");
  p.changePort(null);
  await p.rpc("attach");
  assert.equal(p.launches(), 1);
  assert.deepEqual(p.calls, [[51001, "sync"], [51003, "attach"]]);
});

test("a lost action response never replays the action", async () => {
  const p = panel();
  p.loseResponse();
  await assert.rejects(p.rpc("release"), /Check the conversation/);
  assert.deepEqual(p.calls, [[51001, "release"]]);
});
