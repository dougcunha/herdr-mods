import test from "node:test";
import assert from "node:assert/strict";
import { lineStart } from "../mods/files-md/doc.js";
import { aboveRoot, ancestorsOf, crumbsOf, inside, joinRoot, parentOf, placeOf, treeRows, withPlace } from "../mods/files-md/tree.js";

const dir = (name) => ({ name, dir: true }), file = (name) => ({ name, dir: false });

test("the tree shows the rows of open folders in the order on the screen", () => {
  const entries = new Map([["", [dir("a"), dir("b"), file("x")]], ["a", [dir("c")]], ["a/c", [file("y")]], ["b", [file("z")]]]);
  // "a/c" is open but its parent rows decide where it shows; "b" is loaded but closed.
  assert.deepEqual(treeRows(entries, new Set(["a", "a/c"])).map((r) => [r.path, r.depth]), [["a", 0], ["a/c", 1], ["a/c/y", 2], ["b", 0], ["x", 0]]);
  assert.equal(treeRows(entries, new Set(["a", "a/c"]), 2).length, 2);
});

test("a folder contains its own files, not those of a folder with a longer name", () => {
  assert.ok(inside("src/a", "src"));
  assert.equal(inside("src-old/a", "src"), false);
  assert.equal(parentOf("a"), "");
  assert.deepEqual(ancestorsOf("a/b/c"), ["a", "a/b"]);
});

test("a long breadcrumb keeps the last parts, and … opens the folder above them", () => {
  assert.deepEqual(crumbsOf("a/b/c", 2), [{ path: "a", label: "…" }, { path: "a/b", label: "b" }, { path: "a/b/c", label: "c" }]);
  assert.deepEqual(crumbsOf("folder/a-very-long-name", 6, 5).map((c) => c.label), ["…", "a-very-long-name"]);
  assert.deepEqual(crumbsOf(""), []);
});

test("a new copy of the panel finds the place of its root and machine", () => {
  const place = { folders: ["a", "a/b"], sel: { path: "a/b/f.js", dir: false }, open: true };
  const all = withPlace(null, "D:\\repo", null, place);
  assert.deepEqual(placeOf(all, "D:/repo", null), place);
  assert.equal(placeOf(all, "D:/repo", "server"), null);
  // The value comes from a file on disk: a bad one gives no place, not an error.
  for (const bad of [null, "x", { "|D:/repo": 3 }]) assert.equal(placeOf(bad, "D:/repo", null), null);
  assert.deepEqual(placeOf({ "|r": { sel: { path: 3 } } }, "r", null), { folders: [], sel: null, open: false });
});

test("only the newest places stay", () => {
  let all = {};
  for (let i = 0; i < 25; i++) all = withPlace(all, `r${i}`, null, { folders: Array.from({ length: 100 }, (_, n) => `f${n}`), sel: null, open: false });
  all = withPlace(all, "r5", null, { folders: [], sel: null, open: false });
  assert.equal(Object.keys(all).length, 20);
  assert.equal(placeOf(all, "r4", null), null);
  assert.equal(placeOf(all, "r24", null).folders.length, 60);
  assert.ok(placeOf(all, "r5", null));
});

test("the root goes 1 folder up until the top of the drive, the share or the disk", () => {
  const up = (path) => { const r = aboveRoot(path); return r && [r.root, r.name]; };
  assert.deepEqual(up("D:\\MyProjects\\repo\\"), ["D:/MyProjects", "repo"]);
  assert.deepEqual(up("D:/MyProjects"), ["D:/", "MyProjects"]);
  assert.deepEqual(up("/home/me"), ["/home", "me"]);
  assert.deepEqual(up("/home"), ["/", "home"]);
  assert.deepEqual(up("/home/a\\b"), ["/home", "a\\b"]); // a Unix name with a backslash
  assert.deepEqual(up("\\\\wsl.localhost\\Ubuntu\\home"), ["//wsl.localhost/Ubuntu", "home"]);
  for (const top of ["D:/", "D:", "/", "//server/share", "", null, "relative/path"]) assert.equal(up(top), null, String(top));
});

test("a path in the root of a drive has 1 separator", () => {
  assert.equal(joinRoot("D:/", "a/b"), "D:/a/b");
  assert.equal(joinRoot("/", "a"), "/a");
  assert.equal(joinRoot("D:/repo", "a"), "D:/repo/a");
  assert.equal(joinRoot("D:/repo", ""), "D:/repo");
});

test("the start of a line stays inside the text", () => {
  assert.deepEqual([1, 2, 3, 9].map((n) => lineStart("ab\nc\nd", n)), [0, 3, 5, 5]);
});
