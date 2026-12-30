import test from "node:test";
import assert from "node:assert/strict";
import { bindSubmit } from "../mods/agent-chat/reply.js";

function editor(value) {
  const events = {}, sent = [];
  let end = value.length;
  const input = {
    on(name, action) { events[name] = action; },
    selected_range: () => ({ end }),
    set_selected_range(range) { end = range.end; },
    value: () => value,
    set_value(text) { value = text; end = text.length; events.change(); },
    enter(at, shift = false, changeFirst = true) {
      value = value.slice(0, at) + "\n" + value.slice(at);
      end = at + 1;
      if (changeFirst) events.change();
      events.submit({ shift }, { notify() {} });
      if (!changeFirst) events.change();
    },
  };
  bindSubmit(input, (_, text) => sent.push(text));
  return { input, sent };
}

for (const changeFirst of [true, false]) {
  test("Enter restores a multiline draft and UTF-16 cursor when change fires " + (changeFirst ? "first" : "last"), () => {
    const text = "Olá 👋\nsecond line";
    const { input, sent } = editor(text);
    const at = text.indexOf("second");
    input.enter(at, false, changeFirst);
    assert.deepEqual(sent, [text]);
    assert.equal(input.value(), text);
    assert.equal(input.selected_range().end, at);
  });
}

test("Shift+Enter keeps the intended newline and repeated Enter adds none", () => {
  const { input, sent } = editor("one");
  input.enter(3, true);
  assert.deepEqual(sent, []);
  assert.equal(input.value(), "one\n");
  input.enter(4);
  input.enter(4);
  assert.equal(input.value(), "one\n");
  assert.equal(input.selected_range().end, 4);
});

test("Enter in an empty editor leaves no empty line", () => {
  const { input, sent } = editor("");
  input.enter(0);
  assert.equal(input.value(), "");
  assert.deepEqual(sent, [""]);
});
