// node --test tests/release.test.mjs
// Runs tools/release.mjs in a temporary Git repository.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { nextBeta, nextHotfix, promoted } from "../tools/release.mjs";

const TOOL = fileURLToPath(new URL("../tools/release.mjs", import.meta.url));

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "release-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file, text) => writeFileSync(join(dir, file), text);
  const release = (...args) => spawnSync(process.execPath, [TOOL, ...args], { cwd: dir, encoding: "utf8" });
  const run = (...args) => { const r = release(...args); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  const commit = (file, text) => { write(file, text); git("add", file); git("commit", "-qm", `Change ${file}`); };
  const version = (ref) => git("show", `${ref}:SETUP-PROMPT.md`).match(/herdr-mods-version: (\S+)/)[1];
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  // The settings of this computer must not change the result.
  for (const key of ["core.autocrlf", "commit.gpgsign", "tag.gpgsign", "tag.forceSignAnnotated"]) git("config", key, "false");
  git("config", "merge.conflictStyle", "diff3");
  mkdirSync(join(dir, "whats-new"));
  write("SETUP-PROMPT.md", "<!-- herdr-mods-setup-version: 312 -->\n<!-- herdr-mods-version: 1.0.0 -->\n# Prompt\n");
  write("whats-new/1.0.0.md", "- first\n");
  write("whats-new/index.json", '[\n  "1.0.0"\n]\n');
  write("mod.js", "one\n");
  git("add", ".");
  git("commit", "-qm", "1.0.0");
  git("branch", "beta");
  return { dir, git, write, release, run, commit, version };
}

test("the numbers of the next versions", () => {
  assert.equal(nextBeta("1.0.1"), "1.1.0-beta.1");
  assert.equal(nextBeta("1.1.0-beta.9"), "1.1.0-beta.10");
  assert.equal(nextHotfix("1.0.9"), "1.0.10");
  assert.equal(promoted("1.1.0-beta.4"), "1.1.0");
  assert.equal(promoted("1.1.0-beta.4", true), "2.0.0");
  assert.throws(() => nextHotfix("1.1.0-beta.1"));
  assert.throws(() => promoted("1.1.0"));
});

test("beta, hotfix, promotion, and the next beta", (t) => {
  const { dir, git, write, release, run, commit, version } = setup(t);

  git("switch", "-q", "beta");
  commit("feature.js", "new\n");
  assert.match(release("beta").stderr, /Write the release notes/);
  write("whats-new/next.md", "- **a:** feature\n");
  run("beta");
  assert.equal(version("beta"), "1.1.0-beta.1");
  assert.equal(existsSync(join(dir, "whats-new/next.md")), false);

  // Work in progress on beta must survive a hotfix.
  git("switch", "-qc", "fix", "main");
  commit("mod.js", "fixed\n");
  write("whats-new/next.md", "- **b:** fix\n");
  run("hotfix");
  assert.equal(version("main"), "1.0.1");
  assert.equal(version("beta"), "1.1.0-beta.2");
  assert.equal(git("show", "beta:mod.js"), "fixed");
  assert.equal(git("show", "beta:feature.js"), "new");
  assert.equal(git("show", "beta:whats-new/1.1.0-beta.2.md"), "- **b:** fix");
  assert.deepEqual(JSON.parse(git("show", "main:whats-new/index.json")), ["1.0.0", "1.0.1"]);
  assert.deepEqual(JSON.parse(git("show", "beta:whats-new/index.json")), ["1.0.0", "1.0.1", "1.1.0-beta.1", "1.1.0-beta.2"]);

  git("switch", "-q", "beta");
  assert.match(run("promote"), /Make them a summary/);
  const draft = readFileSync(join(dir, "whats-new/next.md"), "utf8");
  assert.match(draft, /^<!-- summary of 1\.1\.0 -->\n- \*\*a:\*\* feature\n- \*\*b:\*\* fix/);
  assert.match(release("beta").stderr, /is the draft of 1\.1\.0/);
  assert.match(release("promote", "--major").stderr, /not of 2\.0\.0/);
  run("promote");
  assert.equal(version("main"), "1.1.0");
  assert.equal(git("rev-parse", "main"), git("rev-parse", "beta"));
  assert.doesNotMatch(git("show", "main:whats-new/1.1.0.md"), /summary of/);
  assert.equal(git("status", "--porcelain"), "");

  // beta has no work of its own: it follows the hotfix.
  git("switch", "-q", "fix");
  git("merge", "-q", "--ff-only", "main");
  commit("mod.js", "fixed again\n");
  write("whats-new/next.md", "- **b:** fix 2\n");
  run("hotfix");
  assert.equal(version("beta"), "1.1.1");

  git("switch", "-q", "beta");
  commit("feature.js", "newer\n");
  write("whats-new/next.md", "- **a:** more\n");
  run("beta");
  assert.equal(version("beta"), "1.2.0-beta.1");
  assert.deepEqual(git("tag").split("\n"), ["v1.0.1", "v1.1.0", "v1.1.0-beta.1", "v1.1.0-beta.2", "v1.1.1", "v1.2.0-beta.1"]);
  assert.equal(git("worktree", "list").split("\n").length, 1);
});

test("a hotfix that conflicts with beta moves no branch", (t) => {
  const { git, write, release, commit } = setup(t);
  git("switch", "-q", "beta");
  commit("mod.js", "beta\n");
  write("whats-new/next.md", "- x\n");
  release("beta");
  git("switch", "-qc", "fix", "main");
  commit("mod.js", "fixed\n");
  write("whats-new/next.md", "- fix\n");
  const before = [git("rev-parse", "main"), git("rev-parse", "beta")];
  const r = release("hotfix");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /conflicts: mod\.js/);
  assert.deepEqual([git("rev-parse", "main"), git("rev-parse", "beta")], before);
  assert.doesNotMatch(git("tag"), /v1\.0\.1/);
});

test("a hotfix does not start at beta, and does not touch open changes of a checked out beta", (t) => {
  const { dir, git, write, release, run, commit } = setup(t);
  git("switch", "-q", "beta");
  commit("feature.js", "new\n");
  write("whats-new/next.md", "- x\n");
  run("beta");
  write("whats-new/next.md", "- fix\n");
  assert.match(release("hotfix").stderr, /another version than main/);

  const fix = join(dir, "..", `${dir.split(/[\\/]/).pop()}-fix`);
  t.after(() => rmSync(fix, { recursive: true, force: true }));
  git("worktree", "add", "-q", "-b", "fix", fix, "main");
  writeFileSync(join(fix, "mod.js"), "fixed\n");
  execFileSync("git", ["commit", "-qam", "Fix"], { cwd: fix });
  writeFileSync(join(fix, "whats-new/next.md"), "- fix\n");
  const inFix = () => spawnSync(process.execPath, [TOOL, "hotfix"], { cwd: fix, encoding: "utf8" });

  write("mod.js", "open change\n");
  assert.match(inFix().stderr, /No branch moved/);
  git("checkout", "--", "mod.js");
  write("feature.js", "open change\n");
  assert.equal(inFix().status, 0);
  assert.equal(readFileSync(join(dir, "feature.js"), "utf8"), "open change\n");
  assert.equal(readFileSync(join(dir, "mod.js"), "utf8"), "fixed\n");
  assert.equal(readFileSync(join(dir, "whats-new/next.md"), "utf8"), "- fix\n");
});
