import test from "node:test";
import assert from "node:assert/strict";
import { syncWorktreeSkills } from "../mods/powermods-core/worktree-skills.js";
import { maybeSkillsService, skillsService, extractPromptSkills, adaptPromptForAgent } from "../mods/powermods-core/skills-client.js";

test("TC-06: syncWorktreeSkills runs when enabled and service is available", async () => {
  const calls = [];
  const res = await syncWorktreeSkills({
    path: "/tmp/wt",
    on: "remote-1",
    enabled: true,
    service: {
      syncManifest: async (args) => {
        calls.push(args);
        return { ok: true, skipped: false, linked: ["base-skill"], converted: [], errors: [] };
      },
    },
  });
  assert.deepEqual(calls, [{ project: "/tmp/wt", on: "remote-1" }]);
  assert.deepEqual(res, { synced: true, linked: 1, converted: 0, note: null });
});

test("TC-06: syncWorktreeSkills skips when disabled or service missing", async () => {
  let called = false;
  const service = { syncManifest: async () => { called = true; return { ok: true }; } };
  const off = await syncWorktreeSkills({ path: "/tmp/wt", enabled: false, service });
  assert.deepEqual(off, { synced: false, note: null });
  assert.equal(called, false);

  const missing = await syncWorktreeSkills({ path: "/tmp/wt", enabled: true, service: null });
  assert.deepEqual(missing, { synced: false, note: null });
});

test("TC-06: syncWorktreeSkills warns without throwing on error result or rejection", async () => {
  const toasts = [];
  const notifyFn = (t) => toasts.push(t);

  const rErr = await syncWorktreeSkills({
    path: "/tmp/wt",
    enabled: true,
    service: { syncManifest: async () => ({ ok: false, errors: ["catalog mismatch"] }) },
    notifyFn,
  });
  assert.equal(rErr.synced, false);
  assert.match(rErr.note, /catalog mismatch/);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].level, "warning");

  const rThrow = await syncWorktreeSkills({
    path: "/tmp/wt",
    enabled: true,
    service: { syncManifest: async () => { throw new Error("node missing"); } },
    notifyFn,
  });
  assert.equal(rThrow.synced, false);
  assert.match(rThrow.note, /node missing/);
  assert.equal(toasts.length, 2);
});

test("skills-client checks alive and version and exposes pure helpers", () => {
  const prev = globalThis.skillBundles;
  try {
    delete globalThis.skillBundles;
    assert.equal(maybeSkillsService(), null);
    assert.throws(() => skillsService(), /Skill Bundles service/);

    globalThis.skillBundles = { version: 0, alive: () => true };
    assert.equal(maybeSkillsService(), null);

    globalThis.skillBundles = { version: 1, alive: () => false };
    assert.equal(maybeSkillsService(), null);

    const svc = { version: 1, alive: () => true };
    globalThis.skillBundles = svc;
    assert.equal(maybeSkillsService(), svc);
    assert.equal(skillsService(), svc);
  } finally {
    if (prev === undefined) delete globalThis.skillBundles;
    else globalThis.skillBundles = prev;
  }

  assert.deepEqual(extractPromptSkills("/sdd-triar --jira ABC-1\n/compact\n/api/v1/users\n```\n/ignored-in-code\n```\n$domain-modeling", ["explicit-sk"]), [
    "sdd-triar",
    "domain-modeling",
    "explicit-sk",
  ]);
  assert.deepEqual(adaptPromptForAgent("/sdd-triar --jira ABC-1", "codex", ["sdd-triar"]), {
    text: "$sdd-triar --jira ABC-1",
    rewritten: ["sdd-triar"],
  });
  assert.deepEqual(adaptPromptForAgent("/sdd-triar --jira ABC-1", "claude", ["sdd-triar"]), {
    text: "/sdd-triar --jira ABC-1",
    rewritten: [],
  });
});
