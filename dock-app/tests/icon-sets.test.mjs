import test from "node:test";
import assert from "node:assert/strict";
import { pictureOf, readSet, validId } from "../mods/files-md/icon-sets.js";
import { kindOf } from "../mods/files-md/kinds.js";

const at = (file) => `mods/files-md/icon-sets/win7/${file}`;
const set = (more = {}) => readSet("win7", JSON.stringify({ name: "Windows 7",
  icons: { folder: "f.png", "folder-open": "fo.png", "folder-junction": "fj.png", file: "file.png", "file-code": "code.png" },
  extensions: { cs: "cs.png", "d.ts": "dts.png" }, names: { Dockerfile: "docker.png" },
  overlays: { symlink: "arrow.png", junction: "arrow.png" }, ...more }));
const path = (s, ...kind) => pictureOf(s, kindOf(...kind))?.path;

test("the picture comes from the name, then the extension, then the type", () => {
  assert.equal(path(set(), "dockerfile", false), at("docker.png"));
  assert.equal(path(set(), "a.CS", false), at("cs.png"));
  assert.equal(path(set(), "a.d.ts", false), at("dts.png"));
  assert.equal(path(set(), "a.ts", false), at("code.png"));
  assert.equal(path(set(), "a.zzz", false), at("file.png"));
  assert.equal(path(set(), "src", true, true), at("fo.png"));
  // A folder with the name of a file type is a folder.
  assert.equal(path(set(), "lib.cs", true), at("f.png"));
});

test("a symbolic link, a junction and a usual item never look the same", () => {
  const look = (s, link, dir) => pictureOf(s, kindOf("a.cs", dir, false, link));
  assert.deepEqual(look(set(), "symlink", true), { path: at("f.png"), overlay: at("arrow.png") });
  assert.deepEqual(look(set(), "junction", true), { path: at("fj.png"), overlay: at("arrow.png") });
  assert.deepEqual(look(set(), "symlink", false), { path: at("cs.png"), overlay: at("arrow.png") });
  // A set that cannot mark a link leaves it to the line icon.
  const plain = set({ overlays: {} });
  assert.equal(look(plain, "symlink", true), null);
  assert.equal(look(plain, "symlink", false), null);
});

test("a bad set gives no set, and a bad entry is left out", () => {
  for (const text of ["", "{", "3", "null", "{}", '{ "icons": { "folder": "../x.png" } }']) assert.equal(readSet("win7", text), null);
  const s = set({ extensions: { cs: "C:/x.png", py: "a/b.png", go: "go.exe" } });
  assert.equal(s.extensions.size, 0);
  assert.equal(readSet("../x", '{ "icons": { "folder": "f.png" } }'), null);
  assert.equal(validId("default"), false);
  assert.equal(pictureOf(null, kindOf("a.cs", false)), null);
});
