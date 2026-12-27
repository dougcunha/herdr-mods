// Run with node --test agent-wall-app/tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { tailOf } from "../mods/agent-wall/tail.js";
import { ScreenReader } from "../mods/agent-wall/reader.js";
import { gridOf, sections, wallCards, withOffline } from "../mods/agent-wall/wall.js";

const rule = "─".repeat(200);
const agent = (address, status, more = {}) => ({ address, status, title: address, space_name: "s", tab_name: "1", ...more });
const term = (address, status, parent = null) => ({ address, state: "live", status, parent });
const order = (cards) => cards.map((c) => c.a.address).join(" ");

test("tail: cuts the input box and the footer of Claude Code", () => {
  const screen = ["● Done.", "", "", "✶ Zigzagging…", "", rule, "❯ a draft", "  second line", rule, "  ⏵⏵ auto mode on", "", ""].join("\n");
  assert.deepEqual(tailOf(screen, { app: "claude-code", status: "working" }), ["● Done.", "", "✶ Zigzagging…"]);
});

test("tail: keeps the menu of a blocked agent and shortens its rule", () => {
  const screen = [rule, " Trust this folder?", "", " ❯ No, exit", "   Yes, I trust this folder"].join("\n");
  assert.deepEqual(tailOf(screen, { app: "claude-code", status: "blocked" }),
    ["─".repeat(24), " Trust this folder?", "", " ❯ No, exit", "   Yes, I trust this folder"]);
});

test("tail: a table with rules is not an input box", () => {
  const screen = ["text", rule, "a  b", rule, "end"].join("\n");
  assert.equal(tailOf(screen, { app: "claude-code", status: "idle" }).at(-1), "end");
});

test("tail: cuts the input line of Codex, not a message that was sent", () => {
  const idle = ["• Completed.", "", "› Ask Codex to do anything", "", "  GPT · ~/x", "  ? for shortcuts"].join("\n");
  assert.deepEqual(tailOf(idle, { app: "codex", status: "idle" }), ["• Completed."]);
  const sent = ["› Run it", "", "• Working (3s)"].join("\n");
  assert.deepEqual(tailOf(sent, { app: "codex", status: "working" }), ["› Run it", "", "• Working (3s)"]);
});

test("tail: count, shared indent, empty screens and other agents", () => {
  assert.deepEqual(tailOf("  a\n    b\n  c", { count: 2 }), ["  b", "c"]);
  assert.deepEqual(tailOf("\n\n"), []);
  assert.deepEqual(tailOf(null), []);
  assert.deepEqual(tailOf("x\n› y", { app: "other" }), ["x", "› y"]);
});

test("tail: an image and its frame become 1 line", () => {
  const cells = (row) => ["\u0305", "\u030d", "\u030e"].map((col) => `\u{10EEEE}${row}${col}`).join("");
  const one = ["Look:", "  ╭───╮", `  │${cells("\u0305")}│`, `  │${cells("\u030d")}│`, "  ╰───╯", "", "● Done."];
  assert.deepEqual(tailOf(one.join("\n")), ["Look:", "  ▣ Image", "", "● Done."]);
  const two = ["  ╭───╮ ╭───╮", `  │${cells("\u0305")}│ │${cells("\u0305")}│`, "  ╰───╯ ╰───╯", "end"];
  assert.deepEqual(tailOf(two.join("\n")), ["▣ 2 images", "end"].map((l, i) => (i ? l : `  ${l}`)));
  assert.deepEqual(tailOf([cells("\u030d"), cells("\u030e"), rule, "text"].join("\n")).at(-1), "text"); // the top is off the screen
  assert.deepEqual(tailOf(`a\n${cells("\u0305")}`), ["a", "▣ Image"]); // the last line
});

test("reader: working every second, remote every 5, idle only on a change and once more", async () => {
  let now = 0;
  const reads = [];
  const r = new ScreenReader(async (a) => { reads.push(a); return `${a}@${now}`; }, () => now);
  const list = [{ address: "w", status: "working", sig: "1" }, { address: "m/r", status: "working", sig: "1", remote: true }, { address: "i", status: "idle", sig: "1" }];
  for (now = 0; now <= 10000; now += 1000) await r.tick(list, () => {});
  const count = (a) => reads.filter((x) => x === a).length;
  assert.deepEqual([count("w"), count("m/r"), count("i")], [11, 3, 2]);
  await r.tick(list.map((a) => (a.address === "i" ? { ...a, sig: "2" } : a)), () => {});
  assert.equal(count("i"), 3);
});

test("reader: a slow read is not started twice; a failed one keeps the text", async () => {
  let now = 0, go, fail = false, changes = 0;
  const r = new ScreenReader(() => (fail ? Promise.reject(new Error("gone")) : new Promise((ok) => { go = ok; })), () => now);
  const list = [{ address: "a", status: "working", sig: "1" }];
  const first = r.tick(list, () => changes++);
  now = 9000;
  assert.equal(r.due(list).length, 0);
  go("text"); await first;
  now = 20000; fail = true;
  await r.tick(list, () => changes++);
  assert.deepEqual([r.get("a").text, r.get("a").failed, changes], ["text", true, 2]);
  assert.equal(r.due(list).length, 0);
  r.due([]);
  assert.equal(r.get("a"), null);
});

test("cards: urgency order, pins first, stable inside a status", () => {
  const list = [agent("i", "idle"), agent("w1", "working"), agent("w2", "working", { pinned: true }), agent("q", "waiting"), agent("d", "done"), agent("b", "blocked"), agent("w3", "working")];
  assert.equal(order(wallCards(list, [])), "b d w2 w1 w3 q i");
});

test("cards: sub-agents are lines; a blocked one gets a card; a plain program is left out", () => {
  const agents = [agent("p", "working"), agent("kid", "working")];
  const cards = wallCards(agents, [term("p", "working"), term("kid", "working", "p"), term("deep", "blocked", "kid"), term("build", null, "p")]);
  assert.equal(order(cards), "deep p");
  assert.deepEqual(cards[1].subs.map((s) => [s.address, s.depth]), [["kid", 0], ["deep", 1]]);
  assert.equal(cards[0].a.sub, true);
});

test("offline: agents of a lost machine stay, closed ones go", () => {
  const seen = new Map(), all = [agent("t1", "idle"), agent("vps/t1", "working")];
  withOffline(all, seen, new Set());
  const lost = withOffline([all[0]], seen, new Set(["vps"]));
  assert.deepEqual(lost.map((a) => [a.address, Boolean(a.offline)]), [["t1", false], ["vps/t1", true]]);
  assert.equal(withOffline([all[0]], seen, new Set()).length, 1);
});

test("sections: hidden, search and counts", () => {
  const cards = wallCards([agent("a", "blocked"), agent("b", "idle"), agent("c", "working"), agent("h", "blocked")], []);
  const s = sections(cards, { hidden: new Set(["h"]) });
  assert.deepEqual([order(s.main), order(s.idle), order(s.hidden), s.total, s.need, s.hiddenNeed], ["a c", "b", "h", 3, 1, true]);
  assert.equal(order(sections(cards, { query: "C" }).main), "c");
  assert.equal(sections(cards, { query: "zzz" }).need, 2);
});

test("grid: at least 1 column, cards fill the width", () => {
  assert.deepEqual(gridOf(300), { cols: 1, card: 300 });
  assert.deepEqual(gridOf(1116), { cols: 3, card: 364 });
});

test("the wall checks for Codex pickers between turns without polling all idle agents", async () => {
  let now = 0;
  const reader = new ScreenReader(async () => "", () => now);
  const list = [{ address: "a", status: "idle", watchPicker: true }, { address: "b", status: "idle" }];
  await reader.tick(list, () => {});
  now = 1500;
  await reader.tick(list, () => {}); // One final frame after a status change.
  now = 4500;
  assert.deepEqual(reader.due(list).map((a) => a.address), ["a"]);
  assert.deepEqual(gridOf(1116, { min: 480 }), { cols: 2, card: 552 });
});
