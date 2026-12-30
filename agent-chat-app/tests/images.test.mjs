import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pageImages } from "../mods/agent-chat/helper/images.mjs";
import { readSession } from "../mods/agent-chat/helper/readers.mjs";
import { transcript } from "../mods/agent-chat/helper/transcript.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=", "base64");

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "chat images "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

test("local images preserve text, order and original Markdown, sharing identical bytes", t => {
  const home = fixture(t);
  const path = join(home, "my (sample).png");
  writeFileSync(path, png);
  const text = "First ![A](my%20(sample).png) then ![B](" + pathToFileURL(path) + ") last";
  const item = { kind: "reply", text };
  pageImages(home).stage([item], home);
  assert.equal(item.text, text);
  assert.deepEqual(item.parts.map(p => p.text ?? p.label), ["First ", "A", " then ", "B", " last"]);
  assert.equal(item.parts[1].path, item.parts[3].path);
  assert.deepEqual(readFileSync(join(home, item.parts[1].path)), png);
  assert.equal(readdirSync(join(home, "cache/agent-chat")).length, 1);
});

test("code, tool output, missing files, URLs and invalid image headers are skipped", t => {
  const home = fixture(t);
  writeFileSync(join(home, "a.png"), png);
  writeFileSync(join(home, "bad.png"), "wrong");
  const items = ["```md\n![](a.png)\n```", "`![](a.png)`", "![](missing.png)", "![](https://example.org/a.png)", "![](bad.png)"].map(text => ({ kind: "reply", text }));
  items.push({ kind: "tool", text: "![](a.png)" });
  pageImages(home).stage(items, home);
  assert.ok(items.every(i => !i.parts));
});

for (const agent of ["codex", "claude"]) test(agent + " includes native image attachments without sending base64 to the view", async t => {
  const home = fixture(t), data = png.toString("base64");
  const dir = join(home, agent === "codex" ? ".codex/sessions" : ".claude/projects/demo");
  mkdirSync(dir, { recursive: true });
  const row = agent === "codex"
    ? { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_image", image_url: "data:image/png;base64," + data }] } }
    : { type: "user", message: { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data } }] } };
  writeFileSync(join(dir, "example.jsonl"), JSON.stringify(row) + "\n");
  const images = pageImages(home);
  const session = await readSession({ home, agent, id: "example", attach: images.attach });
  const { items } = transcript(session);
  images.stage(items, home);
  assert.equal(items[0].parts[0].width, 1);
  assert.ok(!JSON.stringify(items).includes(data));
});
