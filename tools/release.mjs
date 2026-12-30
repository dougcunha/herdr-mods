#!/usr/bin/env node
// Makes a version of the kit: the number, the release notes, the commits, the merge between `main` and `beta`, and the
// Git tag. It changes only the local repository. It never pushes.
//
//   node tools/release.mjs beta              1.1.0-beta.3 -> 1.1.0-beta.4. Run it on the branch `beta`.
//   node tools/release.mjs hotfix            1.0.0 -> 1.0.1. Run it on a branch that starts at `main` and has the fix.
//                                            It also merges `main` into `beta` and makes the next beta.
//   node tools/release.mjs promote [--major] 1.1.0-beta.4 -> 1.1.0 (or 2.0.0) on `main` and on `beta`.
//                                            The first run writes a draft of the notes. Edit it and run it again.
//   node tools/release.mjs check             Checks the version line, the notes and whats-new/index.json.
//
// The notes of the next version are in whats-new/next.md. The rules are in AGENTS.md ("Versions and channels").

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compareVersions, isBetaVersion, isSemver, parseVersion, readVersionLine } from "../mods-hub-app/mods/mods-hub/version.js";

const PROMPT = "SETUP-PROMPT.md";
const NEXT = "whats-new/next.md";
const INDEX = "whats-new/index.json";
const DRAFT = /^<!-- summary of (\S+) -->\n?/;
/** The files that a release itself changes. A merge conflict in one of them needs no person. */
const OWN = [PROMPT, INDEX];

export function nextBeta(v) {
  const [major, minor, patch, beta] = parseVersion(v);
  return isBetaVersion(v) ? `${major}.${minor}.${patch}-beta.${beta + 1}` : `${major}.${minor + 1}.0-beta.1`;
}

export function nextHotfix(v) {
  if (isBetaVersion(v)) throw new Error(`${v} is a beta. A hotfix starts at main.`);
  const [major, minor, patch] = parseVersion(v);
  return `${major}.${minor}.${patch + 1}`;
}

export function promoted(v, major = false) {
  if (!isBetaVersion(v)) throw new Error(`${v} is not a beta. There is nothing to promote.`);
  const [x, y, z] = parseVersion(v);
  return major ? `${x + 1}.0.0` : `${x}.${y}.${z}`;
}

/** `whats-new/index.json`: the versions that have notes, oldest first. */
export function indexOf(folder) {
  const list = readdirSync(join(folder, "whats-new")).filter((n) => n.endsWith(".md")).map((n) => n.slice(0, -3))
    .filter(isSemver).sort(compareVersions);
  return JSON.stringify(list, null, 2) + "\n";
}

const lf = (text) => text.replace(/\r\n/g, "\n");
const read = (folder, file) => lf(readFileSync(join(folder, file), "utf8"));

function git(folder, ...args) {
  return execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function ok(folder, ...args) {
  try { git(folder, ...args); return true; } catch { return false; }
}

const isAncestor = (repo, a, b) => ok(repo, "merge-base", "--is-ancestor", a, b);

function versionAt(repo, ref) {
  const v = readVersionLine(git(repo, "show", `${ref}:${PROMPT}`));
  if (!v) throw new Error(`${PROMPT} of ${ref} has no herdr-mods-version line`);
  return v;
}

/** The notes of the next version. `summaryOf`: the stable version that the draft of `promote` must be for. */
function readNext(repo, summaryOf = null) {
  const text = existsSync(join(repo, NEXT)) ? read(repo, NEXT).trim() : "";
  if (!text) throw new Error(`Write the release notes in ${NEXT} first.`);
  const draft = text.match(DRAFT)?.[1] ?? null;
  if (draft && !summaryOf) throw new Error(`${NEXT} is the draft of ${draft}. Finish the promotion or delete the file.`);
  if (!draft && summaryOf) throw new Error(`${NEXT} has notes of a beta that is not released. Run "release.mjs beta" first.`);
  if (draft !== summaryOf) throw new Error(`${NEXT} is the draft of ${draft}, not of ${summaryOf}. Delete the file and run the command again.`);
  const notes = text.replace(DRAFT, "").trim();
  if (!notes) throw new Error(`${NEXT} is empty.`);
  return notes + "\n";
}

/** Writes the version, its notes and the index in `folder`, and commits only these files. Returns the commit. */
function commitVersion(folder, version, notes) {
  const prompt = readFileSync(join(folder, PROMPT), "utf8");
  if (!readVersionLine(prompt)) throw new Error(`${PROMPT} has no herdr-mods-version line`);
  const file = `whats-new/${version}.md`;
  if (existsSync(join(folder, file))) throw new Error(`${file} exists already.`);
  writeFileSync(join(folder, PROMPT), prompt.replace(/(<!--\s*herdr-mods-version:\s*)\S+/, (_m, start) => start + version));
  writeFileSync(join(folder, file), notes);
  writeFileSync(join(folder, INDEX), indexOf(folder));
  const paths = [PROMPT, INDEX, file];
  if (ok(folder, "ls-files", "--error-unmatch", NEXT)) paths.push(NEXT);
  rmSync(join(folder, NEXT), { force: true });
  git(folder, "add", "-A", "--", ...paths);
  git(folder, "commit", "-m", `Release ${version}`, "--", ...paths);
  return git(folder, "rev-parse", "HEAD");
}

/** Runs `work(folder)` in a temporary worktree at `ref`. The worktree goes away, also after an error. */
function inWorktree(repo, ref, work) {
  const parent = mkdtempSync(join(tmpdir(), "herdr-release-"));
  const folder = join(parent, "tree");
  git(repo, "worktree", "add", "--detach", folder, ref);
  try {
    return work(folder);
  } finally {
    ok(repo, "worktree", "remove", "--force", folder);
    rmSync(parent, { recursive: true, force: true });
    ok(repo, "worktree", "prune");
  }
}

/** Merges `commit` into the worktree. The conflicts of the files that a release writes keep the side of the worktree. */
function mergeInto(folder, commit, message) {
  // A fixed conflict style: resolveOwn reads the markers.
  if (ok(folder, "-c", "merge.conflictStyle=merge", "-c", "rerere.enabled=false", "merge", "--no-ff", "-m", message, commit)) return;
  const files = git(folder, "diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
  const other = files.filter((f) => f !== INDEX && f !== PROMPT);
  if (!files.length || other.length) {
    throw new Error(`The merge of main into beta has conflicts${other.length ? `: ${other.join(", ")}` : ""}. No branch moved. `
      + "Merge the fix into beta by hand first, then run the command again.");
  }
  for (const file of files) resolveOwn(folder, file);
  git(folder, "add", "--", ...files);
  git(folder, "commit", "-m", message);
}

/** The index is made again by commitVersion. In the prompt, only the version line may conflict: beta keeps its own. */
function resolveOwn(folder, file) {
  if (file === INDEX) { writeFileSync(join(folder, INDEX), indexOf(folder)); return; }
  const text = readFileSync(join(folder, PROMPT), "utf8").replace(
    /<<<<<<<[^\n]*\n((?:(?!=======)[^\n]*\n)*)=======\r?\n((?:(?!>>>>>>>)[^\n]*\n)*)>>>>>>>[^\n]*\n/g,
    (all, ours, theirs) => {
      const rest = (s) => lf(s).replace(/<!--\s*herdr-mods-version:[^\n]*\n/, "");
      return rest(ours) === rest(theirs) ? ours : all;
    });
  if (text.includes("<<<<<<<")) throw new Error(`The merge of main into beta has conflicts in ${PROMPT}. No branch moved. Merge the fix into beta by hand first, then run the command again.`);
  writeFileSync(join(folder, PROMPT), text);
}

/** The folder of the worktree that has `branch` checked out, or null. */
function checkedOutAt(repo, branch) {
  for (const block of git(repo, "worktree", "list", "--porcelain").split(/\r?\n\r?\n/)) {
    if (block.split(/\r?\n/).includes(`branch refs/heads/${branch}`)) return block.match(/^worktree (.*)$/m)[1].trim();
  }
  return null;
}

/** Moves the branches forward to the new commits. All of them are checked before the first one moves. */
function moveBranches(repo, moves) {
  const todo = moves.map(([branch, commit]) => ({ branch, commit, old: git(repo, "rev-parse", `refs/heads/${branch}`), at: checkedOutAt(repo, branch) }));
  for (const { branch, commit, old, at } of todo) {
    if (!isAncestor(repo, old, commit)) throw new Error(`${branch} moved during the release. Run the command again.`);
    if (!at) continue;
    const changed = new Set(git(at, "diff", "--name-only", old, commit).split("\n"));
    const local = [...git(at, "diff", "--name-only", "HEAD").split("\n"), ...git(at, "ls-files", "--others", "--exclude-standard").split("\n")]
      .filter((f) => f && f !== NEXT && changed.has(f));
    if (local.length) throw new Error(`${at} has changes that are not committed in files of this release: ${local.join(", ")}. No branch moved.`);
  }
  for (const { branch, commit, old, at } of todo) {
    if (at) {
      // A tracked next.md goes away with the release: put the committed text back, so that Git can delete it.
      if (ok(at, "ls-files", "--error-unmatch", NEXT)) ok(at, "checkout", "HEAD", "--", NEXT);
      git(at, "merge", "--ff-only", commit);
    } else git(repo, "update-ref", `refs/heads/${branch}`, commit, old);
  }
}

function checkRemote(repo, branches) {
  if (!ok(repo, "remote", "get-url", "origin")) return;
  if (!ok(repo, "fetch", "--quiet", "origin")) console.warn("Could not fetch from origin. The check uses the last known state.");
  for (const b of branches) {
    if (ok(repo, "rev-parse", "--verify", "--quiet", `refs/remotes/origin/${b}`) && !isAncestor(repo, `refs/remotes/origin/${b}`, `refs/heads/${b}`)) {
      throw new Error(`The local branch ${b} does not have all commits of origin/${b}. Update it first.`);
    }
  }
}

function newTag(repo, version) {
  if (ok(repo, "rev-parse", "--verify", "--quiet", `refs/tags/v${version}`)) throw new Error(`The tag v${version} exists already.`);
}

/** Makes the tags and moves the branches. Without all the tags (a signature can fail), no branch moves. */
function publish(repo, releases, moves) {
  const made = [];
  try {
    for (const [version, commit] of releases) {
      git(repo, "tag", "-m", `Release ${version}`, `v${version}`, commit);
      made.push(`v${version}`);
    }
    moveBranches(repo, moves);
  } catch (e) {
    for (const tag of made) ok(repo, "tag", "-d", tag);
    throw e;
  }
  console.log(`Released ${made.join(" and ")}. To publish: git push --atomic origin ${[...moves.map(([b]) => b), ...made].join(" ")}`);
}

function beta(repo) {
  if (git(repo, "branch", "--show-current") !== "beta") throw new Error("Run this command on the branch beta.");
  checkRemote(repo, ["main", "beta"]);
  if (!isAncestor(repo, "main", "beta")) throw new Error("beta does not have all commits of main. Merge main into beta first.");
  const version = nextBeta(versionAt(repo, "HEAD"));
  newTag(repo, version);
  const notes = readNext(repo);
  if (git(repo, "status", "--porcelain", "--", PROMPT, INDEX)) throw new Error(`Commit your changes of ${PROMPT} and ${INDEX} first.`);
  const open = git(repo, "status", "--porcelain").split("\n").filter((l) => l && !l.endsWith(NEXT)).length;
  if (open) console.warn(`${open} changed files are not committed. They are not a part of ${version}.`);
  const commit = commitVersion(repo, version, notes);
  publish(repo, [[version, commit]], [["beta", commit]]);
}

function hotfix(repo) {
  checkRemote(repo, ["main", "beta"]);
  const head = git(repo, "rev-parse", "HEAD"), old = versionAt(repo, "main");
  if (!isAncestor(repo, "main", head)) throw new Error("This branch does not have all commits of main. Start the hotfix at main.");
  if (versionAt(repo, head) !== old) throw new Error("This branch has another version than main. A hotfix starts at main and does not change the version.");
  const version = nextHotfix(old), betaVersion = versionAt(repo, "beta");
  // Without work of its own, beta is equal to the stable version and follows it.
  const follow = isAncestor(repo, "beta", head), next = follow ? null : nextBeta(betaVersion);
  newTag(repo, version);
  if (next) newTag(repo, next);
  const notes = readNext(repo);
  const main = inWorktree(repo, head, (folder) => commitVersion(folder, version, notes));
  const newBeta = follow ? main : inWorktree(repo, "beta", (folder) => {
    // Notes of a beta that is not released stay for the next beta.
    const pending = ok(folder, "ls-files", "--error-unmatch", NEXT) ? readFileSync(join(folder, NEXT)) : null;
    mergeInto(folder, main, `Merge ${version} into beta`);
    commitVersion(folder, next, notes);
    if (pending) {
      writeFileSync(join(folder, NEXT), pending);
      git(folder, "add", "--", NEXT);
      git(folder, "commit", "-m", "Keep the notes of the next beta", "--", NEXT);
    }
    return git(folder, "rev-parse", "HEAD");
  });
  publish(repo, next ? [[version, main], [next, newBeta]] : [[version, main]], [["beta", newBeta], ["main", main]]);
  // The branch of the fix can be another branch than main: its next.md is used up.
  if (!ok(repo, "ls-files", "--error-unmatch", NEXT)) rmSync(join(repo, NEXT), { force: true });
}

function promote(repo, major) {
  checkRemote(repo, ["main", "beta"]);
  if (!isAncestor(repo, "main", "beta")) throw new Error("beta does not have all commits of main. Merge main into beta first.");
  const from = versionAt(repo, "beta"), stable = versionAt(repo, "main"), version = promoted(from, major);
  newTag(repo, version);
  if (ok(repo, "cat-file", "-e", `beta:${NEXT}`) && !DRAFT.test(lf(git(repo, "show", `beta:${NEXT}`)) + "\n")) {
    throw new Error(`beta has notes in ${NEXT} that are not released. Run "release.mjs beta" first.`);
  }
  if (!existsSync(join(repo, NEXT))) {
    const names = JSON.parse(git(repo, "show", `beta:${INDEX}`)).filter((v) => isBetaVersion(v) && compareVersions(v, stable) > 0);
    const parts = names.map((v) => git(repo, "show", `beta:whats-new/${v}.md`));
    writeFileSync(join(repo, NEXT), `<!-- summary of ${version} -->\n${parts.join("\n")}\n`);
    console.log(`Wrote the notes of ${names.length} betas to ${NEXT}. Make them a summary for a person who comes from ${stable}, `
      + `keep the first line, and run the command again to release ${version}.`);
    return;
  }
  const notes = readNext(repo, version);
  const commit = inWorktree(repo, "beta", (folder) => commitVersion(folder, version, notes));
  publish(repo, [[version, commit]], [["beta", commit], ["main", commit]]);
  if (!ok(repo, "ls-files", "--error-unmatch", NEXT)) rmSync(join(repo, NEXT), { force: true });
}

function check(repo) {
  const version = readVersionLine(read(repo, PROMPT));
  if (!version) throw new Error(`${PROMPT} has no herdr-mods-version line`);
  if (!existsSync(join(repo, "whats-new", `${version}.md`))) throw new Error(`whats-new/${version}.md is missing.`);
  if (read(repo, INDEX) !== indexOf(repo)) throw new Error(`${INDEX} does not list the files of whats-new.`);
  console.log(`Version ${version}: the notes and the index are correct.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, ...flags] = process.argv.slice(2);
    if (flags.some((f) => f !== "--major" || command !== "promote")) throw new Error(`Unknown option: ${flags.join(" ")}`);
    const here = command === "check" ? dirname(dirname(fileURLToPath(import.meta.url))) : process.cwd();
    const repo = git(here, "rev-parse", "--show-toplevel");
    const commands = { beta, hotfix, check, promote: (r) => promote(r, flags.includes("--major")) };
    if (!commands[command]) throw new Error("Use one of: beta, hotfix, promote [--major], check");
    commands[command](repo);
  } catch (e) {
    console.error(String(e.stderr || e.message).trim());
    process.exit(1);
  }
}
