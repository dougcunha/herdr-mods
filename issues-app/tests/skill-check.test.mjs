import test from "node:test";
import assert from "node:assert/strict";
import { extractPromptSkills, adaptPromptForAgent } from "../mods/issues/skills-client.js";
import {
  buildSkillPlan,
  toggleBundle,
  selectOnlySkill,
  toggleSkip,
  togglePersist,
  resolveApplyPayload,
  hasPendingApply,
  codexRewriteFor,
} from "../mods/issues/skill-check-model.js";

test("TC-01: extractPromptSkills handles leading commands, built-ins, paths, fences, and explicit list", () => {
  const prompt = [
    "/sdd-triar --jira ABC-1 --modo auto",
    "/compact",
    "/help",
    "/plan",
    "/clear",
    "/skills",
    "/api/v1/users",
    "/usr/bin/node",
    "```md",
    "/inside-code-fence",
    "$also-inside-fence",
    "```",
    '"""',
    "/inside-quotes-fence",
    '"""',
    "/grill-me",
    "$domain-modeling",
    "/custom-missing",
    "/sdd-triar duplicate",
  ].join("\n");

  const got = extractPromptSkills(prompt, ["explicit-one", "sdd-triar"]);
  assert.deepEqual(got, ["sdd-triar", "grill-me", "domain-modeling", "custom-missing", "explicit-one"]);
});

test("TC-02: adaptPromptForAgent rewrites recognized /skill to $skill only for codex", () => {
  const crlf = "/sdd-triar --jira ABC-1 --modo auto\r\n/unknown-cmd\r\n/api/v1\r\n```\r\n/sdd-triar\r\n```\r\n";
  const codex = adaptPromptForAgent(crlf, "codex", ["sdd-triar"]);
  assert.equal(codex.text, "$sdd-triar --jira ABC-1 --modo auto\r\n/unknown-cmd\r\n/api/v1\r\n```\r\n/sdd-triar\r\n```\r\n");
  assert.deepEqual(codex.rewritten, ["sdd-triar"]);

  for (const agent of ["claude", "agy", "opencode"]) {
    const res = adaptPromptForAgent(crlf, agent, ["sdd-triar"]);
    assert.equal(res.text, crlf);
    assert.deepEqual(res.rewritten, []);
  }
});

test("TC-07: skill-check-model handles bundle defaults, multi-select, only/skip, and persist guardrail", () => {
  const inspect = {
    available: true,
    knownSkills: ["sdd-hotfix", "orphan-sk", "src-sk", "man-sk"],
    items: [
      {
        name: "sdd-hotfix",
        status: "in_catalog",
        sourceRepo: "me/cat",
        bundles: [
          { name: "release", skills: ["sdd-hotfix", "rel-notes"], missingCount: 1, totalSkills: 2 },
          { name: "sdd", skills: ["sdd-hotfix", "sdd-triar"], missingCount: 2, totalSkills: 2 },
        ],
      },
      { name: "orphan-sk", status: "in_catalog", sourceRepo: "me/cat", bundles: [] },
      { name: "src-sk", status: "in_source", sourceRepo: "other/repo", bundles: [] },
      { name: "man-sk", status: "missing_manifest", sourceRepo: "me/cat", bundles: [] },
      { name: "ready-sk", status: "available", foundIn: "project", bundles: [] },
      { name: "local-sk", status: "conflict", foundIn: "project", bundles: [] },
      { name: "gone-sk", status: "not_found", sourceRepo: null, bundles: [] },
    ],
  };

  let plan = buildSkillPlan(inspect, { target: "worktree" });
  const byName = (p) => Object.fromEntries(p.items.map((x) => [x.name, x]));

  assert.equal(byName(plan)["sdd-hotfix"].action, "bundles");
  assert.deepEqual(byName(plan)["sdd-hotfix"].selectedBundles, ["release"]);
  assert.equal(byName(plan)["orphan-sk"].action, "only");
  assert.equal(byName(plan)["src-sk"].action, "source");
  assert.equal(byName(plan)["man-sk"].action, "manifest");
  assert.equal(byName(plan)["ready-sk"].action, "none");
  assert.equal(byName(plan)["local-sk"].action, "none");
  assert.equal(byName(plan)["gone-sk"].action, "not_found");

  // Multi-bundle select
  plan = toggleBundle(plan, "sdd-hotfix", "sdd");
  assert.deepEqual(byName(plan)["sdd-hotfix"].selectedBundles, ["release", "sdd"]);

  // Persist must ALWAYS remain false in worktree target
  plan = togglePersist(plan, "worktree");
  assert.equal(plan.persist, false);
  const wtPayload = resolveApplyPayload(plan, { target: "worktree" });
  assert.deepEqual(wtPayload, {
    bundles: ["release", "sdd"],
    skills: ["orphan-sk", "src-sk", "man-sk"],
    repos: { "orphan-sk": "me/cat", "src-sk": "other/repo", "man-sk": "me/cat" },
    persist: false,
  });

  // In Open space target, persist toggle works
  plan = togglePersist(plan, "space");
  assert.equal(plan.persist, true);
  assert.equal(resolveApplyPayload(plan, { target: "space" }).persist, true);

  // Toggling all bundles off moves item to skip
  plan = toggleBundle(plan, "sdd-hotfix", "release");
  plan = toggleBundle(plan, "sdd-hotfix", "sdd");
  assert.equal(byName(plan)["sdd-hotfix"].action, "skip");

  // selectOnlySkill and toggleSkip
  plan = selectOnlySkill(plan, "sdd-hotfix");
  assert.equal(byName(plan)["sdd-hotfix"].action, "only");
  plan = toggleSkip(plan, "sdd-hotfix");
  assert.equal(byName(plan)["sdd-hotfix"].action, "skip");
  plan = toggleSkip(plan, "orphan-sk");
  plan = toggleSkip(plan, "src-sk");
  plan = toggleSkip(plan, "man-sk");
  assert.equal(hasPendingApply(plan), false);
  assert.equal(resolveApplyPayload(plan, { target: "space" }), null);

  // codexRewriteFor uses knownSkills when available, else rewrites any non-builtin leading /skill
  assert.deepEqual(codexRewriteFor("/sdd-hotfix K-1\n/gone-sk", "codex", plan), {
    text: "$sdd-hotfix K-1\n/gone-sk",
    rewritten: ["sdd-hotfix"],
  });
  assert.deepEqual(codexRewriteFor("/sdd-hotfix K-1\n/compact", "codex", null), {
    text: "$sdd-hotfix K-1\n/compact",
    rewritten: ["sdd-hotfix"],
  });

  // codereview_02/CR-02: cloneError and warnings are preserved (warnings defaults to []).
  assert.deepEqual(plan.warnings, []);
  const warned = buildSkillPlan({ available: true, cloneError: "offline", warnings: ["EACCES reading plugins"], items: [] });
  assert.equal(warned.cloneError, "offline");
  assert.deepEqual(warned.warnings, ["EACCES reading plugins"]);
});
