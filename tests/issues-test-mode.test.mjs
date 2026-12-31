import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The mods import "herdr", which exists only in the app: the imports are taken out, and the
// functions tested here do not use them.
async function load(path) {
  const source = await readFile(new URL(`../issues-app/mods/${path}`, import.meta.url), "utf8");
  return import(`data:text/javascript,${encodeURIComponent(source.replace(/^import .*$/gm, ""))}`);
}

for (const mod of ["issues", "prs"]) test(`${mod}: Testar comes after SDD hotfix and calls the skill with the key`, async () => {
  const { MODES, ABOUT, DEFAULTS, fill } = await load(`${mod}/prompts.js`);
  const ids = MODES.issue.map(([id]) => id);
  assert.equal(ids[ids.indexOf("hotfix") + 1], "test");
  assert.equal(MODES.issue.find(([id]) => id === "test")[1], "Testar");
  assert.ok(ABOUT.test);
  assert.equal(fill(DEFAULTS.test, { key: "APP-123" }), "/colibri-testar-tarefa APP-123");
});

test("every issue mode has a branch, and the list recognizes the branch of Testar", async () => {
  const { MODES } = await load("issues/prompts.js");
  const { issueBranches } = await load("issues/branch-name.js");
  const branches = issueBranches("APP-123", "name");
  for (const [id] of MODES.issue) assert.ok(branches[id], id);
  assert.equal(branches.test, "agent/test-APP-123-name");
  for (const mod of ["issues", "prs"]) {
    const links = await readFile(new URL(`../issues-app/mods/${mod}/links.js`, import.meta.url), "utf8");
    const pattern = new RegExp(/^const AGENT_BRANCH = \/(.*)\/;/m.exec(links)[1]);
    const m = pattern.exec(branches.test);
    assert.deepEqual([m[3], m[5]], ["test", "APP-123"]);
  }
});
