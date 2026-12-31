import test from "node:test";
import assert from "node:assert/strict";
import { cmdEntries, linkTip } from "../mods/files-md/links.js";

const out = (...lines) => lines.join("\r\n");

test("dir gives the type and the target of each link", () => {
  const entries = cmdEntries(out("junção", "junção [a]", "real folder", "symdir", ".git", ":", "real.txt", "symfile.txt", ":",
    " O volume na unidade C é Windows", "",
    "31/12/2026  15:57    <JUNCTION>     junção [a] [\\??\\C:\\links\\real folder]",
    "12/31/2026  03:57 PM    <SYMLINKD>     symdir [real folder]",
    "31/12/2026  15:57    <SYMLINK>      symfile.txt [real.txt]",
    "31/12/2026  15:57    <DIR>          real folder",
    "               2 arquivo(s)              0 bytes", ""));
  assert.deepEqual(entries, [
    { name: "junção", dir: true },
    { name: "junção [a]", dir: true, link: "junction", target: "C:\\links\\real folder" },
    { name: "real folder", dir: true },
    { name: "symdir", dir: true, link: "symlink", target: "real folder" },
    { name: "real.txt", dir: false },
    { name: "symfile.txt", dir: false, link: "symlink", target: "real.txt" },
  ]);
});

test("the text of dir gives no entries, and an output that is not complete gives null", () => {
  assert.deepEqual(cmdEntries(out(":", ":", " Volume in drive C is Windows", " Directory of C:\\empty", "")), []);
  assert.equal(cmdEntries(out("a", ":", "b")), null);
  assert.equal(cmdEntries(""), null);
});

test("only a link has a tooltip", () => {
  assert.equal(linkTip({ name: "a", dir: true }), null);
  assert.equal(linkTip({ link: "junction", target: "D:\\x" }), "Junction → D:\\x");
  assert.equal(linkTip({ link: "symlink" }), "Symbolic link");
});
