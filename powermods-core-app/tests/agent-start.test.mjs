import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// core.js imports "herdr", which only the app has: load it with stubs.
const source = readFileSync(new URL("../client/core.js", import.meta.url), "utf8")
  .replace(/^import \{[^}]*\} from "herdr";$/m, "const shared = () => null, setShared = () => {};");
const { agentStart } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

test("agentStart: agents that need a flag get the prompt after it", () => {
  assert.deepEqual(agentStart(["copilot"], "fix it"), { argv: ["copilot", "-i", "fix it"] });
  assert.deepEqual(agentStart(["C:\\bin\\copilot.cmd", "--yolo"], "fix it"), { argv: ["C:\\bin\\copilot.cmd", "--yolo", "-i", "fix it"] });
  assert.deepEqual(agentStart(["agy"], "fix it"), { argv: ["agy", "-i", "fix it"] });
  assert.deepEqual(agentStart(["opencode"], "fix it"), { argv: ["opencode", "--prompt", "fix it"] });
});

test("agentStart: other agents get a task, and no prompt adds no flag", () => {
  assert.deepEqual(agentStart(["claude"], "fix it"), { argv: ["claude"], task: "fix it" });
  assert.deepEqual(agentStart(["opencode", "run"], "fix it"), { argv: ["opencode", "run"], task: "fix it" });
  assert.deepEqual(agentStart(["copilot"], ""), { argv: ["copilot"] });
});
