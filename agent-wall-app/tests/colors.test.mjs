import test from "node:test";
import assert from "node:assert/strict";
import { coloredRows, lineColors } from "../mods/agent-wall/colors.js";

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
