// Run with node --test agent-wall-app/tests/*.test.mjs
// The files in screens/ are real screens of Claude Code 2.1.358 and Codex 0.180.0 (submit, multi and trust: typed from one).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readPrompt } from "../mods/agent-wall/prompts.js";
import { sendAnswer } from "../mods/agent-wall/answer.js";

const screen = (name) => readFileSync(new URL(`./screens/${name}.txt`, import.meta.url), "utf8");
const claude = (name) => readPrompt("claude-code", screen(name));
const keys = (p) => p.options.map((o) => o.key).join("");

test("claude: a question that wraps, with descriptions and without the free text option", () => {
  const p = claude("claude-question");
  assert.equal(p.kind, "question");
  assert.equal(p.text, "Which storage engine should the rate limiter use for its counters in production?");
  assert.deepEqual(p.options.map((o) => o.label), ["Redis with a shared cluster for all the regions", "In memory", "Postgres"]);
  assert.match(p.options[1].about, /^Counters live in .* across replicas\.$/);
});

test("claude: a rule below the footer, with or without the session name", () => {
  const text = screen("claude-question").trimEnd(), p = claude("claude-question"), rule = "─".repeat(80);
  for (const last of [rule, `${rule} Order status in the mock ─`]) assert.deepEqual(readPrompt("claude-code", `${text}\n${last}`), p);
  for (const last of ["● Done.", `${rule}\n● Done.`, `${rule}\n${rule}`]) assert.equal(readPrompt("claude-code", `${text}\n${last}`), null);
});

test("claude: the submit step of a series", () => {
  const p = claude("claude-submit");
  assert.equal(p.text, "Color:  Green\nSize:   Small");
  assert.deepEqual(p.options.map((o) => o.label), ["Submit answers", "Cancel"]);
});

test("claude: a command that looks like a menu shows whole, with the real options", () => {
  const p = claude("claude-bash");
  assert.equal(p.kind, "permission");
  assert.equal(p.text, "Do you want to proceed?");
  assert.equal(p.body, `cat > plan.txt <<'EOF'\n1. Yes\n2. No\n\n${"─".repeat(60)}\nDo you want to proceed?\nEOF`);
  assert.deepEqual(p.options.map((o) => o.lasting), [false, true, true, false]);
  assert.match(p.options[1].label, /from this project$/);
});

test("claude: an edit shows the change", () => {
  const p = claude("claude-edit");
  assert.equal(p.body, "1 -hello world\n1 +goodbye world");
  assert.equal(keys(p), "123");
  assert.equal(p.options[1].lasting, true);
});

test("codex: a command of 2 lines", () => {
  const p = readPrompt("codex", screen("codex-command"));
  assert.match(p.body, /\$ printf .* > x\.txt\ntouch y\.txt$/);
  assert.deepEqual(p.options.map((o) => o.label), ["Yes, proceed (y)", "No, and tell Codex what to do differently (esc)"]);
});

test("no buttons: plan, trust, multiple choice, cut menu, codex edit, other agents, no menu", () => {
  for (const name of ["claude-plan", "claude-trust", "claude-multi", "claude-small"]) assert.equal(claude(name), null, name);
  assert.equal(readPrompt("codex", screen("codex-edit")), null);
  assert.equal(readPrompt("opencode", screen("claude-bash")), null);
  assert.equal(readPrompt("claude-code", "● Done.\n"), null);
  assert.equal(readPrompt("claude-code", ""), null);
});

test("no buttons: a menu that lost its top, more text below it, wrong numbers, hidden characters, a cut command", () => {
  const s = screen("claude-bash"), no = (text, why) => assert.equal(readPrompt("claude-code", text), null, why);
  no(s.split("\n").slice(s.split("\n").findIndex((l) => l.startsWith("────")) + 1).join("\n"), "top");
  no(`${s.trimEnd()}\nmore output`, "below");
  no(s.replace("   2. Yes, and always", "   5. Yes, and always"), "numbers");
  no(s.replace("│ cat > plan.txt", "│ cat > \u202eplan.txt"), "hidden");
  no(s.replace(" │ EOF\n", " │ … +12 lines\n"), "cut");
  const c = screen("codex-command");
  assert.equal(readPrompt("codex", c.replace("  touch y.txt\n\n", "  Would you like to run the following command?\n\n")), null, "codex words");
});

test("a long command is marked, and the text of 2 commands gives 2 signatures", () => {
  const s = screen("claude-bash");
  assert.equal(readPrompt("claude-code", s).long, false);
  assert.equal(readPrompt("claude-code", s.replace(" │ EOF", Array(20).fill(" │ x").join("\n"))).long, true);
  assert.notEqual(readPrompt("claude-code", s).sig, readPrompt("claude-code", s.replace("│ cat > plan.txt", "│ cat > other.txt")).sig);
});

// ---- answers --------------------------------------------------------------------

function fake({ status = { app: "claude-code", kind: "permission", state: "blocked" }, text = screen("claude-bash"), code = 0 } = {}) {
  const calls = [];
  const hc = async (args) => {
    calls.push(args.join(" "));
    return { code, stdout: args[0] === "get" ? JSON.stringify({ status }) : args[0] === "read" ? text : "" };
  };
  return { hc, calls, pressed: () => calls.filter((c) => c.startsWith("keys")) };
}
const ask = (f, key = "4") => sendAnswer(f.hc, { address: "t1", app: "claude-code", prompt: claude("claude-bash"), key });

test("answer: presses the key right after the last read", async () => {
  const f = fake();
  assert.equal(await ask(f), null);
  assert.deepEqual(f.calls, ["get t1 --json", "read t1 --lines 0", "keys t1 4"]);
});

test("answer: presses nothing when something is different", async () => {
  const cases = {
    working: { status: { app: "claude-code", state: "working" } },
    kind: { status: { app: "claude-code", kind: "question", state: "blocked" } },
    app: { status: { app: "codex", kind: "permission", state: "blocked" } },
    command: { text: screen("claude-bash").replace("│ cat > plan.txt", "│ cat > other.txt") },
    menu: { text: screen("claude-edit") }, gone: { text: "● Done." }, error: { code: 1 },
  };
  for (const [name, c] of Object.entries(cases)) {
    const f = fake(c);
    assert.equal(typeof (await ask(f)), "string", name);
    assert.deepEqual(f.pressed(), [], name);
  }
  const f = fake();
  assert.equal(typeof (await ask(f, "9")), "string");
  assert.deepEqual(f.pressed(), []);
});

test("codex: the new conversation picker separates labels and descriptions", () => {
  const text = screen("codex-worktree"), p = readPrompt("codex", text);
  assert.equal(p.kind, "question");
  assert.equal(p.text, "Where should the new conversation run?");
  assert.deepEqual(p.options.map((o) => o.label), ["Use current Git worktree", "Create new Git worktree"]);
  assert.equal(p.options[0].about, "Keep using the current working directory");
  const moved = text.replace("› 1.", "  1.").replace("  2.", "› 2.");
  assert.equal(readPrompt("codex", moved).sig, p.sig);
  for (const bad of [text.replace("›", " "), text.replace("2.", "3."), text.replace("esc back", "esc cancel"),
    text.replace("run?", "run…"), text + "other output", text.replace("Create new", "[ ] Create new")]) {
    assert.equal(readPrompt("codex", bad), null);
  }
});

test("codex: a picker between turns still needs a fresh screen and a valid option", async () => {
  const text = screen("codex-worktree"), prompt = readPrompt("codex", text);
  const answer = (f) => sendAnswer(f.hc, { address: "t1", app: "codex", prompt, key: "2" });
  for (const state of ["idle", "done", "blocked"]) {
    const f = fake({ status: { state, app: "codex" }, text });
    assert.equal(await answer(f), null);
    assert.deepEqual(f.pressed(), ["keys t1 2"]);
  }
  for (const [state, current] of [["working", text], ["idle", text.replace("separate", "different")], ["done", screen("codex-command")]]) {
    const f = fake({ status: { state, app: "codex" }, text: current });
    assert.ok(await answer(f));
    assert.deepEqual(f.pressed(), []);
  }
});
