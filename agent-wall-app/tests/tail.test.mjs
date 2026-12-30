import test from "node:test";
import assert from "node:assert/strict";
import { coloredRows, lineColors, wordsOf } from "../mods/agent-wall/colors.js";
import { readFileSync } from "node:fs";
import { readPrompt } from "../mods/agent-wall/prompts.js";
import { tailOf, withoutSidePane } from "../mods/agent-wall/tail.js";
import { wallCards } from "../mods/agent-wall/wall.js";

const RULE = "─".repeat(140);
const box = [RULE, "❯ ", RULE, "  footer"];
const row = (left, cells = left.length, pane = "") => left + " ".repeat(100 - cells) + "│" + pane;
const tail = (lines, app = "claude-code") => tailOf([...lines, ...box].join("\n"), { app, status: "working", count: 12 });

test("the side pane of Claude Code and its edge are not part of the tail", () => {
  const lines = [
    row("  Old answer", undefined, "╭──────────╮"), row("", 0, "│ Changes  │"), row("  ✅ 日本", 9, "│ No files │"),
    row("", 0, "╰──────────╯"), row(""), row(""), row(""), row("  ⠴ Running · 3s · step 1"), row(""),
  ];
  assert.deepEqual(tail(lines), ["Old answer", "", "✅ 日本", "", "⠴ Running · 3s · step 1"]);
});

test("a table in the answer stays complete, with or without a side pane", () => {
  const table = ["┌" + "─".repeat(22) + "┬────┐", ...Array(9).fill("│ " + "x".repeat(20) + " │ ok │"), "└" + "─".repeat(22) + "┴────┘"];
  assert.deepEqual(tail(table), table);
  assert.deepEqual(tail(table.map((l) => row(l))), table);
});

test("a line without its side pane keeps its colors, and the pane adds none", () => {
  const rows = coloredRows("  \x1b[32mRun\x1b[0m ok" + " ".repeat(90) + "\x1b[33m│ pane");
  assert.deepEqual(lineColors(["Run ok"], rows), [[["Run", 2], [" ok", null]]]);
  assert.deepEqual(lineColors(["Run"], rows), []);
});

const screen = (name) => readFileSync(new URL(`./screens/${name}.txt`, import.meta.url), "utf8");
/** The same screen with a pane that has text down to the last row. */
const tall = (text) => text.replace(/│(?=\r?\n)/g, "││ ▾ Changes │ Git 5 files  ✖ 0 │");

test("a menu next to the side pane gives its buttons", () => {
  for (const text of [screen("claude-question-pane"), tall(screen("claude-question-pane"))]) {
    const p = readPrompt("claude-code", text);
    assert.equal(p.text, "Which storage engine should the rate limiter use for its counters in production?");
    assert.deepEqual(p.options.map((o) => o.label), ["Redis", "In memory", "Postgres"]);
    assert.match(p.options[0].about, /^Armazenamento .* produção distribuída\.$/);
  }
  for (const text of [screen("claude-bash-pane"), tall(screen("claude-bash-pane"))]) {
    const p = readPrompt("claude-code", text);
    assert.equal(p.body, "mkdir zz-test-folder && rmdir zz-test-folder");
    assert.deepEqual(p.options.map((o) => o.lasting), [false, true, true, false]);
  }
});

test("the tail of a blocked agent has no side pane", () => {
  const lines = tailOf(tall(screen("claude-question-pane")), { app: "claude-code", status: "blocked", count: 20 });
  assert.ok(lines.length > 10 && lines.every((l) => !l.includes("│")));
});

test("a bar in a command next to the pane never hides a part of the command", () => {
  const text = screen("claude-bash-pane").replace(/ mkdir zz-test-folder && rmdir zz-test-folder */, (m) => ` echo "${"x".repeat(145)}│" ; rm`.slice(0, m.length - 1).padEnd(m.length));
  assert.match(readPrompt("claude-code", text).body, /│/);
});

test("a colored row is cut into words and keeps all its text", () => {
  assert.deepEqual(wordsOf([["  2. ", 2], ["Large  size", null]]), [["  ", 2], ["2. ", 2], ["Large  ", null], ["size", null]]);
});

test("a blocked sub-agent without a pane is read as Claude Code", () => {
  const [card] = wallCards([{ address: "t1", status: "working" }], [
    { address: "t1", state: "live" }, { address: "t2", state: "live", parent: "t1", labels: { "resume.agent": "claude" }, status: "blocked" },
  ]);
  assert.equal(card.a.address, "t2");
  assert.equal(card.a.app, "claude-code");
});

test("side pane stripping handles spinners, bullets, combining marks, CJK, emoji, and Kitty placeholders", () => {
  const lines = [
    row("  ⠋ Thinking… — step 1"),
    row("  • café e\u0301", 12),
    row("  ✅ 日本語 🚀", 13),
    row("  " + "\u{10EEEE}\u0305".repeat(4), 6, " side │ extra text with 🚀 日本語"),
    row("  ❯ done"),
    row(""),
    row(""),
    row("  ✔ Finished"),
    row(""),
  ];
  assert.deepEqual(withoutSidePane(lines), [
    "  ⠋ Thinking… — step 1",
    "  • café e\u0301",
    "  ✅ 日本語 🚀",
    "  " + "\u{10EEEE}\u0305".repeat(4),
    "  ❯ done",
    "",
    "",
    "  ✔ Finished",
    "",
  ]);
});

test("withoutSidePane leaves short inputs and bottom-only bars untouched", () => {
  const short = Array.from({ length: 7 }, (_, i) => row(`  line ${i}`, undefined, " pane"));
  assert.equal(withoutSidePane(short), short);

  const bottomOnly = [
    "  plain line 1",
    "  plain line 2",
    "  plain line 3",
    "  plain line 4",
    row("  bar 1", undefined, " pane"),
    row("  bar 2", undefined, " pane"),
    row("  bar 3", undefined, " pane"),
    row("  bar 4", undefined, " pane"),
    row("  bar 5", undefined, " pane"),
  ];
  assert.equal(withoutSidePane(bottomOnly), bottomOnly);
});
