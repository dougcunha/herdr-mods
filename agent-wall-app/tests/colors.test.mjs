import test from "node:test";
import assert from "node:assert/strict";
import { coloredRows, finishColors, lineColors, previewOf, remember, requestColors } from "../mods/agent-wall/colors.js";
import { ScreenReader } from "../mods/agent-wall/reader.js";

test("terminal foregrounds use the theme, 256-color palette and RGB, ignoring backgrounds and titles", () => {
  const rows = coloredRows("\x1b]2;title\x07  \x1b[32mPASS\x1b[0m ok   \r\n\x1b[48;2;31;32;33;38;5;196mred\x1b[39m!\r\n\x1b[38;2;1;2;255mRGB\x1b[0m");
  assert.deepEqual(lineColors(["PASS ok", "red!", "RGB"], rows), [
    [["PASS", 2], [" ok", null]], [["red", "#ff0000"], ["!", null]], [["RGB", "#0102ff"]],
  ]);
});

test("only matching lines receive colors, with duplicate lines matched from the bottom", () => {
  const rows = coloredRows("\x1b[90mYes\n\x1b[92mYes\n\x1b[38;5;240mNo");
  const colors = lineColors(["Yes", "Changed", "Yes", "No"], rows);
  assert.equal(colors[0][0][1], 8);
  assert.equal(colors[1], undefined);
  assert.equal(colors[2][0][1], 10);
  assert.equal(colors[3][0][1], "#585858");
  assert.deepEqual(lineColors(["Yes"], undefined), []);
});

test("working cards publish text and colors together while prompt detection stays live", async () => {
  let now = 0, text = "ready\nstep 1";
  const reader = new ScreenReader(async () => text, () => now);
  const list = [{ address: "a", status: "working", sig: "working:1" }];
  await reader.tick(list, () => {});
  const entry = reader.get("a");
  finishColors(requestColors(entry), coloredRows("\x1b[32mready\nstep 1"));
  for (let i = 2; i <= 10; i++) {
    now += 1000;
    text = "ready\nstep " + i;
    await reader.tick(list, () => {
      assert.equal(entry.text, text);
      const before = previewOf(entry, "working");
      assert.equal(before.text, "ready\nstep " + (i - 1));
      assert.equal(before.colors.length, 2);
    });
    const request = requestColors(entry);
    assert.equal(requestColors(entry), null);
    finishColors(request, coloredRows("\x1b[34mstep " + i));
    const after = previewOf(entry, "working");
    assert.equal(after.text, text);
    assert.deepEqual(after.colors, [[["ready", 2]], [["step " + i, 4]]]);
  }
});

test("late or missing colors cannot freeze the preview, overwrite new text or color unrelated lines", () => {
  const entry = { text: "ready\nold", revision: 1, sig: "working:1" };
  finishColors(requestColors(entry), coloredRows("\x1b[32mready\nold"));
  Object.assign(entry, { text: "ready\nnext", revision: 2 });
  const slow = requestColors(entry);
  assert.equal(previewOf(entry, "blocked").text, entry.text);
  Object.assign(entry, { text: "ready\nnew", revision: 3 });
  assert.equal(previewOf(entry, "working").text, entry.text);
  finishColors(requestColors(entry), undefined);
  finishColors(slow, coloredRows("\x1b[31mnext"));
  const preview = previewOf(entry, "working");
  assert.equal(preview.text, "ready\nnew");
  assert.deepEqual(preview.colors, [[["ready", 2]]]);
});

test("a card keeps its lines until its screen, its status or the number of lines changes", () => {
  const entry = {}, rows = [], calls = [];
  const make = (...args) => { calls.push(args); return { args }; };
  const first = remember(entry, ["screen", rows, 12], make);
  assert.equal(remember(entry, ["screen", rows, 12], make), first);
  assert.equal(calls.length, 1);
  assert.notEqual(remember(entry, ["screen 2", rows, 12], make), first);
  remember(entry, ["screen 2", [], 12], make);
  assert.equal(calls.length, 3);
  remember(null, ["screen"], make); // no entry yet: nothing to keep it on
  assert.equal(calls.length, 4);
});

test("remember keeps separate named slots so color updates do not recompute tail lines", () => {
  const entry = {};
  let lineCalls = 0, wordCalls = 0;
  const rowsA = [[["ok", 2]]], rowsB = [[["ok", 4]]];
  const lines1 = remember(entry, ["screen", "claude-code", "working", 12], () => (++lineCalls, ["ok"]), "tailLines");
  const words1 = remember(entry, [lines1, rowsA], () => (++wordCalls, [["ok", 2]]), "tailWords");
  const lines2 = remember(entry, ["screen", "claude-code", "working", 12], () => (++lineCalls, ["ok"]), "tailLines");
  const words2 = remember(entry, [lines2, rowsB], () => (++wordCalls, [["ok", 4]]), "tailWords");
  assert.equal(lines2, lines1);
  assert.equal(lineCalls, 1);
  assert.notEqual(words2, words1);
  assert.equal(wordCalls, 2);
});
