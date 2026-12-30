import test from "node:test";
import assert from "node:assert/strict";
import { sendCommand, codexDraft, newlyQueued, sameDraft } from "../mods/agent-chat/reply.js";

const codex = { app: "codex", status: "idle", address: "pc/t7" };
const body = "Melhora os botões";
const input = s => "› earlier\n• answer\n\n› " + s + "\n\n  gpt-5 · project\n  ? for shortcuts\n";
const initial = input("Ask Codex to do anything");
const old = { count: 3, last: body };
const confirmed = { count: 4, last: body };
const idle = { turn: 10, status: { state: "idle" } };

async function simulate({ receipts = [old], screens = [initial], live = [idle], started = false, code = 0 } = {}) {
  const calls = [];
  const take = queue => queue.length > 1 ? queue.shift() : queue[0];
  const exec = async (_, args) => {
    calls.push(args);
    if (args[0] === "read") return { code: 0, stdout: take(screens) };
    if (args[0] === "send") return { code, stdout: JSON.stringify({ started }) };
    return { code: 0 };
  };
  const problem = await sendCommand(exec, codex, body, {
    verify: async () => take(live), receipt: async () => take(receipts), sleep: async () => {},
  });
  return { problem, actions: calls.filter(a => a[0] !== "read").map(a => a[0]) };
}

test("new matching history confirms a late or missing working signal without more keys", async () => {
  for (const started of [null, false]) {
    assert.deepEqual(await simulate({ started, receipts: [old, old, confirmed] }), { problem: null, actions: ["send"] });
  }
});

test("only a stable new Codex draft in the original idle turn gets a single Enter", async () => {
  assert.deepEqual(await simulate({ screens: [initial, input(body)], receipts: [old, old, old, confirmed] }),
    { problem: null, actions: ["send", "keys"] });
  assert.deepEqual((await simulate({ screens: [initial, input(body)], receipts: [old, old, confirmed] })).actions, ["send"]);
});

test("never resubmit a pending message or press Enter after a change, picker, or failed paste", async () => {
  assert.deepEqual((await simulate({ screens: [input(body)] })).actions, []);
  for (const options of [
    { screens: [initial, input(body), input("edited")] },
    { screens: [initial, input(body)], live: [idle, { ...idle, turn: 11 }] },
    { screens: [initial, input(body)], live: [idle, { ...idle, status: { state: "working" } }] },
    { screens: [initial, input(body)], receipts: [old, { count: 4, last: "other" }] },
    { screens: [initial, input(body)], receipts: [null] },
    { screens: [initial, input(body)], code: 9 },
    { screens: [initial, "› " + body + "\n  enter select · esc back"] },
    { screens: [initial, input(body + " extra")] },
  ]) {
    const result = await simulate(options);
    assert.ok(result.problem);
    assert.deepEqual(result.actions, ["send"]);
  }
});

test("parse multiline input without mistaking previous messages for drafts", () => {
  assert.equal(codexDraft(input("one\n  two")), "one\ntwo");
  assert.equal(codexDraft(input("one") + "• other"), null);
  assert.equal(codexDraft("› earlier\n• reply"), null);
});

const attachment = "Teste\nAttached files (open these paths):\n![Clipboard.png](<C:/Temp/test.png>)";
const working = { turn: 10, status: { state: "working" } };
const draftScreen = (text, hint = "tab to queue message") =>
  "• Working (2m 16s · esc to interrupt)\n\n› " + text.replaceAll("\n", "\n  ") +
  "\n  \n\n  GPT-5.3 · project · Working · Context 48% used\n  " + hint;

async function duringTurn({ hint, showQueue, edit, state = working }) {
  const calls = [];
  let pasted = false, queued = false, notice = false, reads = 0;
  const exec = async (_, args) => {
    if (args[0] === "read") {
      if (pasted) reads++;
      const visible = !pasted || queued ? "Ask Codex to do anything" : edit && reads > 1 ? "changed" : attachment;
      const prefix = queued && showQueue ? "Queued messages\n• " + attachment + "\n" : "";
      return { code: 0, stdout: draftScreen(visible, hint).replace("› ", prefix + "› ") };
    }
    calls.push(args[0] === "keys" ? args[2] : args[0]);
    if (args[0] === "keys") queued = true;
    if (args[0] === "send") pasted = true;
    return { code: 0, stdout: '{"started":true}' };
  };
  const problem = await sendCommand(exec, { ...codex, status: "working" }, attachment, {
    verify: async () => pasted ? state : working, receipt: async () => old,
    sleep: async () => {}, queued: () => { notice = true; },
  });
  return { problem, calls, notice };
}

test("a running Codex with a multiline attachment requires an explicit queue receipt", async () => {
  assert.deepEqual(await duringTurn({ showQueue: true }), { problem: null, calls: ["send", "tab"], notice: true });
  const missing = await duringTurn({});
  assert.match(missing.problem, /unconfirmed/);
  assert.deepEqual(missing.calls, ["send", "tab"]);
  assert.equal(missing.notice, false);
});

test("started=true never clears an unconfirmed Codex draft or submits changed content", async () => {
  for (const options of [{ hint: "enter to submit" }, { edit: true }, { state: idle }, { state: { ...working, turn: 11 } }]) {
    const result = await duringTurn(options);
    assert.match(result.problem, /unconfirmed/);
    assert.deepEqual(result.calls, ["send"]);
  }
  assert.match((await simulate({ started: true })).problem, /unconfirmed/);
});

test("codexDraft supports Codex 0.180.0 footers and wrapped long attachment paths", async () => {
  const footer1 = "  GPT-6 Luna medium · D:\\MyProjects\\herdr-mods · main · Ready · Context 63% used\n  ← for agents · ? for shortcuts";
  const footer2 = "  o3 medium · project · Working · Context 48% used\n  tab to queue message";
  const footer3 = "  tab to queue\n";
  assert.equal(codexDraft("› hello\n\n" + footer1), "hello");
  assert.equal(codexDraft("› hello\n\n" + footer2), "hello");
  assert.equal(codexDraft("› hello\n\n" + footer3), "hello");

  const longPath = "C:/Users/dougc/AppData/Local/herdr-core/default/files/t198/878fd4a7-6711-4972-a283-f2677cb8f1b1-Clipboard.png";
  const msg = "Teste\nAttached files (open these paths):\n![Clipboard.png](<" + longPath + ">)";
  const wrapped = "Teste\n  Attached files (open these\n  paths):\n  ![Clipboard.png](<C:/Users/dougc/AppData/Local/herdr-core/default/\n  files/t198/878fd4a7-6711-4972-a283-f2677cb8f1b1-Clipboard.png>)";
  assert.equal(sameDraft(codexDraft("› " + wrapped + "\n\n" + footer2), msg), true);
  assert.equal(sameDraft(codexDraft("› " + wrapped + " extra\n\n" + footer2), msg), false);

  const calls = [];
  let pasted = false, queued = false;
  const exec = async (_, args) => {
    if (args[0] === "read") {
      if (!pasted) return { code: 0, stdout: "• Working\n\n› Ask Codex to do anything\n\n" + footer2 + "\n\n" };
      if (!queued) return { code: 0, stdout: "• Working\n\n› " + wrapped + "\n\n" + footer2 + "\n\n" };
      return { code: 0, stdout: "• Working\n\n  ↳ " + wrapped.replaceAll("\n  ", "\n    ") + "\n    alt+↑ edit last queued message\n\n› Ask Codex to do anything\n\n" + footer2 + "\n\n" };
    }
    calls.push(args[0] === "keys" ? args[2] : args[0]);
    if (args[0] === "send") pasted = true;
    if (args[0] === "keys") queued = true;
    return { code: 0, stdout: '{"started":true}' };
  };
  let noticed = false;
  const problem = await sendCommand(exec, { ...codex, status: "working" }, msg, {
    verify: async () => working, receipt: async () => old,
    sleep: async () => {}, queued: () => { noticed = true; },
  });
  assert.equal(problem, null);
  assert.deepEqual(calls, ["send", "tab"]);
  assert.equal(noticed, true);
});

test("newlyQueued recognizes Codex 0.180.0 queue renderings and ignores scrollback recaps", async () => {
  const base = "• Working\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used\n  tab to queue";
  const single = "Check the status of the current build carefully";
  const hintOnly = "• Working\n\n  ↳ " + single + "\n    alt+↑ edit last queued message\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used";
  assert.equal(newlyQueued(base, hintOnly, single), true);

  const endOfTurn = "• Working\n\nMessages to be submitted at end of turn\n  ↳ " + single + "\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used";
  assert.equal(newlyQueued(base, endOfTurn, single), true);

  const afterTool = "• Working\n\nMessages to be submitted after next tool call (press esc to interrupt and send immediately)\n  ↳ " + single + "\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used";
  assert.equal(newlyQueued(base, afterTool, single), true);

  const fourLines = "First line of the message\nSecond line with details\nThird line of context\nFourth line dropped by TUI";
  const truncated = "• Working\n\n  ↳ First line of the message\n    Second line with details\n    Third line of context…\n    alt+↑ edit last queued message\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used";
  assert.equal(newlyQueued(base, truncated, fourLines), true);

  // Scrollback recap without queue heading or edit hint must NOT confirm queueing
  const recap = "• Done\n  ↳ Recap: " + single + "\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used";
  assert.equal(newlyQueued(base, recap, single), false);
  const exactRecap = "• Done\n  ↳ " + single + "\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used";
  assert.equal(newlyQueued(base, exactRecap, single), false);

  // Queued immediately on Enter during a working turn (no extra Tab needed)
  let pasted = false, noticed = false;
  const calls = [];
  const exec = async (_, args) => {
    if (args[0] === "read") return { code: 0, stdout: pasted ? afterTool : base };
    calls.push(args[0]);
    if (args[0] === "send") pasted = true;
    return { code: 0, stdout: '{"started":true}' };
  };
  const problem = await sendCommand(exec, { ...codex, status: "working" }, single, {
    verify: async () => working, receipt: async () => old,
    sleep: async () => {}, queued: () => { noticed = true; },
  });
  assert.equal(problem, null);
  assert.deepEqual(calls, ["send"]);
  assert.equal(noticed, true);
});

test("tab to queue hint works with trailing newlines and narrow label", async () => {
  const narrow = "› " + body + "\n\n  o3 · Working · Context 48% used\n  tab to queue\n\n\n";
  const calls = [];
  let pasted = false, queued = false;
  const exec = async (_, args) => {
    if (args[0] === "read") {
      if (!pasted) return { code: 0, stdout: "• Working\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used\n  tab to queue\n\n\n" };
      if (!queued) return { code: 0, stdout: "• Working\n\n" + narrow };
      return { code: 0, stdout: "• Working\n\n  ↳ " + body + "\n    ↑ edit\n\n› Ask Codex to do anything\n\n  o3 · Working · Context 48% used\n  tab to queue\n\n\n" };
    }
    calls.push(args[0] === "keys" ? args[2] : args[0]);
    if (args[0] === "send") pasted = true;
    if (args[0] === "keys") queued = true;
    return { code: 0, stdout: '{"started":true}' };
  };
  const problem = await sendCommand(exec, { ...codex, status: "working" }, body, {
    verify: async () => working, receipt: async () => old, sleep: async () => {},
  });
  assert.equal(problem, null);
  assert.deepEqual(calls, ["send", "tab"]);
});

test("cliCommand accepts built-in slash commands without a transcript receipt", async () => {
  const claude = { app: "claude-code", status: "idle", address: "t9" };
  const okExec = async (_, args) => ({ code: 0, stdout: args[0] === "send" ? '{"started":false}' : "" });
  const check = { cliCommand: true, verify: async () => idle, receipt: async () => old, sleep: async () => {} };
  assert.equal(await sendCommand(okExec, claude, "/mcp", check), null);

  const blockedExec = async () => ({ code: 9, stdout: "" });
  assert.match(await sendCommand(blockedExec, claude, "/mcp", check), /asks/);

  let reads = 0;
  const cleared = async (_, args) => ({
    code: 0,
    stdout: args[0] === "send"
      ? '{"started":false}'
      : ++reads === 1 ? initial : "MCP Servers\n  enter select · esc back",
  });
  assert.equal(await sendCommand(cleared, codex, "/mcp", check), null);

  let stuckReads = 0;
  const stuck = async (_, args) => ({
    code: 0,
    stdout: args[0] === "send"
      ? '{"started":false}'
      : ++stuckReads === 1 ? initial : input("/mcp"),
  });
  assert.match(await sendCommand(stuck, codex, "/mcp", check), /unconfirmed/);
});
