// node --test mods-hub-app/tests/paths.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { sameFolder, normFolder, isInsideHome, parseRepoSlug, normalizeFolderMap } from "../mods/mods-hub/paths.js";

test("normFolder and sameFolder normalize separators and trailing slashes", () => {
  assert.equal(normFolder("  D:\\MyProjects\\agent-skills\\  "), "D:/MyProjects/agent-skills");
  assert.equal(normFolder("D:\\"), "D:/");
  assert.equal(sameFolder("C:\\Users\\dougc\\"), sameFolder("c:/users/dougc"));
});

test("isInsideHome handles Windows case, prefix collisions, tilde, Unix, and empty values", () => {
  const winHome = "C:\\Users\\dougc";
  assert.equal(isInsideHome("", winHome), true);
  assert.equal(isInsideHome("   ", winHome), true);
  assert.equal(isInsideHome("D:/MyProjects/agent-skills", ""), true);
  assert.equal(isInsideHome("~", winHome), true);
  assert.equal(isInsideHome("~/.config/herdr-app/cache", winHome), true);
  assert.equal(isInsideHome("~\\.config\\herdr-app", winHome), true);
  assert.equal(isInsideHome("C:\\Users\\dougc", winHome), true);
  assert.equal(isInsideHome("c:/users/dougc/.config/herdr-app/cache/skill-bundles", winHome), true);
  assert.equal(isInsideHome("C:\\Users\\dougc2\\skills", winHome), false);
  assert.equal(isInsideHome("D:/MyProjects/agent-skills", winHome), false);

  const unixHome = "/home/alex";
  assert.equal(isInsideHome("/home/alex/.config/herdr-app", unixHome), true);
  assert.equal(isInsideHome("/home/alex2/skills", unixHome), false);
  assert.equal(isInsideHome("/home/Alex/skills", unixHome), false);
  assert.equal(isInsideHome("/opt/skills", unixHome), false);
});

test("parseRepoSlug accepts owner/name and GitHub URLs and rejects invalid inputs", () => {
  assert.equal(parseRepoSlug("dougcunha/agent-skills"), "dougcunha/agent-skills");
  assert.equal(parseRepoSlug("https://github.com/dougcunha/agent-skills.git"), "dougcunha/agent-skills");
  assert.equal(parseRepoSlug("https://github.com/dougcunha/agent-skills/"), "dougcunha/agent-skills");
  assert.equal(parseRepoSlug("git@github.com:ColibriAgile/agents-skills.git"), "ColibriAgile/agents-skills");
  assert.equal(parseRepoSlug("ssh://git@github.com/org_1/repo.2.git"), "org_1/repo.2");

  assert.equal(parseRepoSlug(""), null);
  assert.equal(parseRepoSlug("only-name"), null);
  assert.equal(parseRepoSlug("a/b/c"), null);
  assert.equal(parseRepoSlug("-bad/repo"), null);
  assert.equal(parseRepoSlug("owner/.."), null);
  assert.equal(parseRepoSlug("./repo"), null);
  assert.equal(parseRepoSlug("owner/my repo"), null);
  assert.equal(parseRepoSlug("https://gitlab.com/owner/repo"), null);
});

test("normalizeFolderMap respects optionalFolder", () => {
  const input = [
    { name: "a/one", folder: "D:/repos/one" },
    { name: "b/two", folder: "" },
    { name: "c/three", folder: null },
    { name: "d/four" },
    { name: "", folder: "D:/bad" },
    null,
    { name: "e/five", folder: 123 },
  ];
  assert.deepEqual(normalizeFolderMap(input), [
    { name: "a/one", folder: "D:/repos/one" },
  ]);
  assert.deepEqual(normalizeFolderMap(input, { optionalFolder: true }), [
    { name: "a/one", folder: "D:/repos/one" },
    { name: "b/two", folder: "" },
    { name: "c/three", folder: "" },
    { name: "d/four", folder: "" },
  ]);
  assert.deepEqual(normalizeFolderMap("nope", { optionalFolder: true }), []);
});
