// Integration tests for link-skills.mjs availability & sync-manifest operations.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const script = fileURLToPath(new URL("../mods/skill-bundles/link-skills.mjs", import.meta.url));
const WINDOWS = process.platform === "win32";
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
const write = (p, text) => { fs.mkdirSync(join(p, ".."), { recursive: true }); fs.writeFileSync(p, text); };
const call = (input) => JSON.parse(execFileSync("node", [script, JSON.stringify(input)], { encoding: "utf8" }));

function makeFixture() {
  const base = fs.mkdtempSync(join(os.tmpdir(), "sb-avail-"));
  const catalog = join(base, "catalog");
  const sourcesRoot = join(base, "sources");
  const otherSrc = join(sourcesRoot, "other", "repo");
  const proj = join(base, "proj");
  const homeDir = join(base, "home");

  fs.mkdirSync(catalog, { recursive: true });
  git(catalog, "init", "-q");
  write(join(catalog, "bundles.yaml"), [
    "repo: me/cat",
    "bundles:",
    "  core:",
    "    description: Base",
    "    skills:",
    "      - base-skill",
    "  sdd:",
    "    description: SDD",
    "    skills:",
    "      - sdd-triar",
    "      - sdd-hotfix",
    "      - sdd-prd",
    "  release:",
    "    description: Release",
    "    skills:",
    "      - sdd-hotfix",
    "      - rel-notes",
    "  tiny-shared:",
    "    description: Small",
    "    skills:",
    "      - shared-sk",
    "  big-shared:",
    "    description: Big",
    "    skills:",
    "      - shared-sk",
    "      - extra-1",
    "      - extra-2",
    "  conflict-b:",
    "    description: Conflict",
    "    skills:",
    "      - local-conflict",
    "",
  ].join("\n"));

  const catSkills = ["base-skill", "sdd-triar", "sdd-hotfix", "sdd-prd", "rel-notes", "shared-sk", "extra-1", "extra-2", "local-conflict"];
  for (const s of catSkills) {
    write(join(catalog, "skills", s, "SKILL.md"), `---\nname: ${s}\ndescription: ${s}\n---\nBody\n`);
  }

  fs.mkdirSync(otherSrc, { recursive: true });
  git(otherSrc, "init", "-q");
  git(otherSrc, "remote", "add", "origin", "https://github.com/other/repo.git");
  write(join(otherSrc, "src-only", "SKILL.md"), "---\nname: src-only\ndescription: src\n---\n");

  fs.mkdirSync(proj, { recursive: true });
  git(proj, "init", "-q");
  git(proj, "config", "user.email", "test@example.com");
  git(proj, "config", "user.name", "Test");
  write(join(proj, "skills.yaml"), "bundles:\n  - core\n");
  write(join(proj, "README.md"), "repo\n");
  git(proj, "add", "skills.yaml", "README.md");
  git(proj, "commit", "-q", "-m", "init");

  fs.mkdirSync(homeDir, { recursive: true });
  return { base, catalog, sourcesRoot, proj, homeDir };
}

test("TC-03: availability is harness- and account-aware (incl. Windows agy skills.json)", () => {
  const f = makeFixture();
  try {
    // Only in ~/.claude/skills -> available for claude and opencode, missing for codex and agy.
    write(join(f.homeDir, ".claude", "skills", "claude-only", "SKILL.md"), "---\nname: claude-only\n---\n");
    // Only in custom CLAUDE_CONFIG_DIR -> available only when accountDir is passed.
    const claudeAlt = join(f.base, "claude-alt");
    write(join(claudeAlt, "skills", "alt-claude", "SKILL.md"), "---\nname: alt-claude\n---\n");
    // Only in custom CODEX_HOME -> available for codex when accountDir matches.
    const codexAlt = join(f.base, "codex-alt");
    write(join(codexAlt, "skills", "alt-codex", "SKILL.md"), "---\nname: alt-codex\n---\n");
    // Global ~/.agents/skills -> codex, agy, opencode.
    write(join(f.homeDir, ".agents", "skills", "agents-global", "SKILL.md"), "---\nname: agents-global\n---\n");
    // Global ~/.gemini/config/plugins/demo/skills -> agy only.
    write(join(f.homeDir, ".gemini", "config", "plugins", "demo", "skills", "agy-plugin", "SKILL.md"), "---\nname: agy-plugin\n---\n");
    // Global ~/.config/opencode/skills -> opencode only.
    write(join(f.homeDir, ".config", "opencode", "skills", "oc-global", "SKILL.md"), "---\nname: oc-global\n---\n");

    const rClaude = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "claude", homeDir: f.homeDir, skills: ["claude-only", "alt-claude", "agents-global"] });
    const byClaude = Object.fromEntries(rClaude.items.map((x) => [x.name, x]));
    assert.equal(byClaude["claude-only"].status, "available");
    assert.equal(byClaude["alt-claude"].status, "not_found");
    assert.equal(byClaude["agents-global"].status, "not_found");

    const rClaudeAlt = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "claude", accountDir: claudeAlt, homeDir: f.homeDir, skills: ["alt-claude", "claude-only"] });
    const byClaudeAlt = Object.fromEntries(rClaudeAlt.items.map((x) => [x.name, x]));
    assert.equal(byClaudeAlt["alt-claude"].status, "available");
    assert.equal(byClaudeAlt["alt-claude"].foundIn, "account");
    assert.equal(byClaudeAlt["claude-only"].status, "not_found");

    const rCodex = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "codex", accountDir: codexAlt, homeDir: f.homeDir, skills: ["alt-codex", "agents-global", "claude-only"] });
    const byCodex = Object.fromEntries(rCodex.items.map((x) => [x.name, x]));
    assert.equal(byCodex["alt-codex"].status, "available");
    assert.equal(byCodex["agents-global"].status, "available");
    assert.equal(byCodex["claude-only"].status, "not_found");

    const rOc = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "opencode", homeDir: f.homeDir, skills: ["oc-global", "claude-only", "agents-global"] });
    const byOc = Object.fromEntries(rOc.items.map((x) => [x.name, x]));
    assert.equal(byOc["oc-global"].status, "available");
    assert.equal(byOc["claude-only"].status, "available");
    assert.equal(byOc["agents-global"].status, "available");

    const rAgyGlobal = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "agy", homeDir: f.homeDir, skills: ["agy-plugin", "claude-only"] });
    const byAgyG = Object.fromEntries(rAgyGlobal.items.map((x) => [x.name, x]));
    assert.equal(byAgyG["agy-plugin"].status, "available");
    assert.equal(byAgyG["claude-only"].status, "not_found");

    // Link base-skill, then test Windows agy .agents/skills.json requirement.
    call({ op: "apply", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, link: ["base-skill"], remove: [] });
    const rAgyWithIndex = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "agy", homeDir: f.homeDir, skills: ["base-skill"] });
    assert.equal(rAgyWithIndex.items[0].status, "available");

    if (WINDOWS) {
      fs.rmSync(join(f.proj, ".agents", "skills.json"), { force: true });
      const rAgyNoIndex = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "agy", homeDir: f.homeDir, skills: ["base-skill"] });
      assert.equal(rAgyNoIndex.items[0].status, "missing_manifest");
    }
  } finally {
    fs.rmSync(f.base, { recursive: true, force: true });
  }
});

test("TC-04: projected worktree excludes main checkout Extra skills", () => {
  const f = makeFixture();
  try {
    // Link sdd-triar as Extra skill in main checkout.
    call({ op: "apply", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, link: ["sdd-triar"], extra: ["sdd-triar"], remove: [] });
    // Commit a Git-tracked Local skill under .claude/skills.
    write(join(f.proj, ".claude", "skills", "tracked-local", "SKILL.md"), "---\nname: tracked-local\n---\n");
    git(f.proj, "add", ".claude/skills/tracked-local/SKILL.md");
    git(f.proj, "commit", "-q", "-m", "tracked local");

    const open = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "claude", homeDir: f.homeDir, projected: false, skills: ["base-skill", "sdd-triar", "tracked-local"] });
    const byOpen = Object.fromEntries(open.items.map((x) => [x.name, x]));
    assert.equal(byOpen["sdd-triar"].status, "available");
    assert.equal(byOpen["tracked-local"].status, "available");

    const proj = call({ op: "availability", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, agent: "claude", homeDir: f.homeDir, projected: true, skills: ["base-skill", "sdd-triar", "tracked-local"] });
    const byProj = Object.fromEntries(proj.items.map((x) => [x.name, x]));
    assert.equal(byProj["base-skill"].status, "available");
    assert.equal(byProj["base-skill"].foundIn, "manifest");
    assert.equal(byProj["tracked-local"].status, "available");
    assert.equal(byProj["tracked-local"].foundIn, "tracked_local");
    assert.equal(byProj["sdd-triar"].status, "in_catalog");
  } finally {
    fs.rmSync(f.base, { recursive: true, force: true });
  }
});

test("TC-05: layered resolution, multi-bundle ordering, and sync-manifest idempotency", () => {
  const f = makeFixture();
  try {
    // Make local-conflict a Conflict by adding a Local folder and naming it in Manifest.
    write(join(f.proj, "skills.yaml"), "bundles:\n  - core\n  - conflict-b\n");
    write(join(f.proj, ".claude", "skills", "local-conflict", "SKILL.md"), "---\nname: local-conflict\n---\nlocal\n");
    // Make rel-notes already available in project so release bundle has fewer missing skills than sdd for sdd-hotfix.
    call({ op: "apply", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot, link: ["rel-notes"], extra: ["rel-notes"], remove: [] });

    const res = call({
      op: "availability",
      project: f.proj,
      clone: f.catalog,
      sourcesRoot: f.sourcesRoot,
      agent: "claude",
      homeDir: f.homeDir,
      projected: false,
      skills: ["base-skill", "local-conflict", "sdd-hotfix", "shared-sk", "src-only", "does-not-exist"],
    });
    const by = Object.fromEntries(res.items.map((x) => [x.name, x]));
    assert.equal(by["base-skill"].status, "missing_manifest");
    assert.equal(by["local-conflict"].status, "conflict");
    assert.equal(by["sdd-hotfix"].status, "in_catalog");
    assert.deepEqual(by["sdd-hotfix"].bundles.map((b) => b.name), ["release", "sdd"]);
    assert.equal(by["sdd-hotfix"].bundles[0].missingCount, 1);
    assert.equal(by["sdd-hotfix"].bundles[1].missingCount, 3);
    assert.equal(by["shared-sk"].status, "in_catalog");
    assert.deepEqual(by["shared-sk"].bundles.map((b) => b.name), ["tiny-shared", "big-shared"]);
    assert.equal(by["src-only"].status, "in_source");
    assert.equal(by["src-only"].sourceRepo, "other/repo");
    assert.equal(by["does-not-exist"].status, "not_found");

    // sync-manifest links missing Manifest skills, leaves Git clean, and is idempotent.
    const s1 = call({ op: "sync-manifest", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot });
    assert.equal(s1.ok, true);
    assert.equal(s1.skipped, false);
    assert.deepEqual(s1.linked, ["base-skill"]);
    assert.equal(git(f.proj, "status", "--porcelain", "--", ".agents/skills/base-skill", ".claude/skills/base-skill").trim(), "");

    const s2 = call({ op: "sync-manifest", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot });
    assert.equal(s2.ok, true);
    assert.deepEqual(s2.linked, []);

    // Skips cleanly when repo has no skills.yaml.
    const plain = join(f.base, "plain");
    fs.mkdirSync(plain, { recursive: true });
    git(plain, "init", "-q");
    const sPlain = call({ op: "sync-manifest", project: plain, clone: f.catalog, sourcesRoot: f.sourcesRoot });
    assert.equal(sPlain.ok, true);
    assert.equal(sPlain.skipped, true);
    assert.equal(sPlain.reason, "no_manifest");

    // Refuses wrong Catalog.
    write(join(f.proj, "skills.yaml"), "catalog: someone/other\nbundles:\n  - core\n");
    const sBad = call({ op: "sync-manifest", project: f.proj, clone: f.catalog, sourcesRoot: f.sourcesRoot });
    assert.equal(sBad.ok, false);
    assert.equal(sBad.reason, "catalog_other");
  } finally {
    fs.rmSync(f.base, { recursive: true, force: true });
  }
});

test("CR-02 & CR-05: subdirectory normalizes to repo root; tracked local checks SKILL.md and frontmatter name", () => {
  const f = makeFixture();
  try {
    const subDir = join(f.proj, "packages", "api");
    fs.mkdirSync(subDir, { recursive: true });
    // Track a non-skill directory (no SKILL.md) and a skill whose frontmatter name differs from folder name.
    write(join(f.proj, ".claude", "skills", "not-a-skill", "README.md"), "not a skill\n");
    write(join(f.proj, ".claude", "skills", "folder-alias", "SKILL.md"), "---\nname: custom-frontmatter-skill\n---\nBody\n");
    git(f.proj, "add", ".claude/skills/not-a-skill/README.md", ".claude/skills/folder-alias/SKILL.md");
    git(f.proj, "commit", "-q", "-m", "tracked fixtures");

    const av = call({
      op: "availability",
      project: subDir,
      clone: f.catalog,
      sourcesRoot: f.sourcesRoot,
      agent: "claude",
      homeDir: f.homeDir,
      projected: true,
      skills: ["base-skill", "not-a-skill", "folder-alias", "custom-frontmatter-skill"],
    });
    const by = Object.fromEntries(av.items.map((x) => [x.name, x]));
    assert.equal(by["base-skill"].status, "available");
    assert.equal(by["base-skill"].foundIn, "manifest");
    assert.equal(by["not-a-skill"].status, "not_found");
    assert.equal(av.items.length, 4);
    assert.equal(av.items[2].status, "available");
    assert.equal(av.items[2].name, "custom-frontmatter-skill");
    assert.equal(av.items[3].status, "available");
    assert.equal(av.items[3].name, "custom-frontmatter-skill");

    const synced = call({ op: "sync-manifest", project: subDir, clone: f.catalog, sourcesRoot: f.sourcesRoot });
    assert.equal(synced.ok, true);
    assert.deepEqual(synced.linked, ["base-skill"]);
    assert.equal(fs.lstatSync(join(f.proj, ".claude", "skills", "base-skill")).isSymbolicLink(), true);
    assert.equal(fs.existsSync(join(subDir, ".claude", "skills", "base-skill")), false);
  } finally {
    fs.rmSync(f.base, { recursive: true, force: true });
  }
});
