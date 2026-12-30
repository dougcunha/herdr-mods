import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { stage, run } from "../mods/agent-chat/helper/attachments.mjs";
import { withFiles, deliver } from "../mods/agent-chat/files.js";
import { pageImages } from "../mods/agent-chat/helper/images.mjs";

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "chat-files "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const path = join(home, "file with spaces.txt");
  writeFileSync(path, "original");
  return { home, path };
}

test("images and documents use private snapshots and round-trip as a single message", async t => {
  const { home, path } = fixture(t);
  const image = fileURLToPath(new URL("../preview-src.png", import.meta.url));
  const files = stage(home, { paths: [image, path] });
  assert.ok(files[0].preview);
  assert.equal(files[1].preview, null);
  writeFileSync(path, "changed");
  const paths = await run(home, { ids: files.map(f => f.id) });
  assert.equal(readFileSync(paths[1], "utf8"), "original");
  const item = { kind: "user", text: withFiles("", files, paths) };
  assert.ok(item.text.includes(paths[1]));
  pageImages(home).stage([item], home);
  assert.ok(item.parts.some(p => p.path));
  await assert.rejects(run(home, { ids: ["../outside"] }), /Invalid/);
});

test("invalid batches roll back without removing files already queued", t => {
  const { home, path } = fixture(t);
  const [first] = stage(home, { paths: [path] });
  assert.throws(() => stage(home, { paths: [path, home] }), /individual/);
  assert.throws(() => stage(home, { paths: [path], count: 8 }), /8 files/);
  assert.throws(() => stage(home, { paths: [path], size: 40 * 1024 * 1024 }), /40 MiB/);
  truncateSync(path, 21 * 1024 * 1024);
  assert.throws(() => stage(home, { paths: [path] }), /20 MiB/);
  assert.deepEqual(readdirSync(join(home, "cache/agent-chat-files")), [first.id]);
});

const target = { address: "remote/t7" };
const files = [{ name: "one.txt", path: "/local/one.txt", size: 10 }, { name: "two.png", path: "/local/two.png", size: 20, preview: true }];

test("each transfer checks the session and the final message uses only destination paths", async () => {
  let checks = 0, index = 0;
  const exec = async (cmd, args) => {
    const file = files[index++];
    assert.equal(cmd, "hc");
    assert.deepEqual(args, ["put", "--json", "remote/t7", file.path]);
    return { code: 0, stdout: JSON.stringify({ bytes: file.size, path: "/remote/" + file.name }) };
  };
  const body = await deliver(exec, target, "Review", files, () => checks++);
  assert.equal(checks, 3);
  assert.match(body, /Review/);
  assert.match(body, /\/remote\/two.png/);
  assert.doesNotMatch(body, /local/);
});

test("failed transfer or changed session aborts delivery and preserves the queue", async () => {
  await assert.rejects(deliver(async () => ({ code: 1 }), target, "", files, () => {}), /Could not send/);
  await assert.rejects(deliver(async () => ({ code: 0, stdout: '{"bytes":2}' }), target, "", files, () => {}), /Incomplete/);
  let checks = 0;
  await assert.rejects(deliver(async () => ({ code: 0, stdout: '{"bytes":10,"path":"/tmp/one.txt"}' }), target, "", files, () => {
    if (++checks === 2) throw Error("Session changed");
  }), /Session changed/);
  assert.equal(files.length, 2);
  assert.throws(() => withFiles("", [files[0]], ["/tmp/bad\nfile"]), /Invalid/);
});
