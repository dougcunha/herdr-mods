// Unit tests for skill-bundles service.js (createService factory).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const manifestUrl = new URL("../mods/skill-bundles/manifest.js", import.meta.url).href;
const clientUrl = new URL("../mods/skill-bundles/skills-client.js", import.meta.url).href;
const raw = readFileSync(new URL("../mods/skill-bundles/service.js", import.meta.url), "utf8")
  .replace(/^import \{[^}]*\} from "herdr";$/m, "const shared = () => null, setShared = () => {};")
  .replace(/^import \* as C from "\.\/catalog\.js";$/m, "const C = {};")
  .replace(/^import \{ writeFileOn \} from "\.\/remote\.js";$/m, "const writeFileOn = async () => {};")
  .replace('from "./manifest.js"', `from "${manifestUrl}"`)
  .replace('from "./skills-client.js"', `from "${clientUrl}"`);
const { createService } = await import(`data:text/javascript,${encodeURIComponent(raw)}`);

function makeCatalogStub({ gitRootPath = "/repo", manifest = "bundles:\n  - core\n", cloneError = null, linkScriptFn = null } = {}) {
  const calls = [];
  return {
    calls,
    gitRoot: async () => gitRootPath,
    place: async () => ({ cache: "/cache", sourcesRoot: "/sources", shared: {} }),
    readOn: async (p) => {
      if (p.endsWith("/skills.yaml")) return manifest;
      if (p.endsWith("/bundles.yaml")) return null;
      return null;
    },
    repoSlug: (s) => (s ? String(s).trim() : null),
    ensureClone: async () => cloneError,
    linkScript: async (input) => {
      calls.push(input);
      if (linkScriptFn) return linkScriptFn(input);
      return { ok: true, linked: [], converted: [], errors: [] };
    },
  };
}

test("CR-01: syncManifest surfaces cloneError instead of returning false ok or misleading catalog_other", async () => {
  const store = { "skill-bundles.catalog": "me/cat" };
  const catalog = makeCatalogStub({ cloneError: "network unreachable" });
  const svc = createService({
    isOff: () => false,
    sharedFn: (k) => store[k] ?? null,
    setSharedFn: (k, v) => { store[k] = v; },
    catalog,
  });

  const res = await svc.syncManifest({ project: "/repo" });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "clone_error");
  assert.deepEqual(res.errors, ["network unreachable"]);
  assert.equal(catalog.calls.length, 0);
});

test("CR-01: ensure fails before persist or apply when required Catalog clone fails", async () => {
  const store = { "skill-bundles.catalog": "me/cat" };
  const catalog = makeCatalogStub({ cloneError: "auth failed" });
  let wrote = false;
  const svc = createService({
    isOff: () => false,
    sharedFn: (k) => store[k] ?? null,
    setSharedFn: (k, v) => { store[k] = v; },
    catalog,
    writeFile: async () => { wrote = true; },
  });

  const res = await svc.ensure({ project: "/repo", bundles: ["sdd"], persist: true });
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.deepEqual(res.errors, ["auth failed"]);
  assert.equal(wrote, false);
  assert.equal(catalog.calls.length, 0);
});

test("CR-02 & CR-06: isOff guards, Git root normalization, persist guardrail, and job lock lifecycle", async () => {
  const store = { "skill-bundles.catalog": "me/cat" };
  const events = [];
  let off = true;
  const catalog = makeCatalogStub({
    gitRootPath: "/repo",
    cloneError: null,
    linkScriptFn: async (input) => {
      if (input.op === "catalog") return { catalog: { repo: "me/cat", bundles: [["sdd", ["sdd-triar"]]] } };
      if (input.op === "apply") return { linked: ["sdd-triar"], converted: [], errors: [] };
      return { ok: true };
    },
  });
  const svc = createService({
    isOff: () => off,
    sharedFn: (k) => store[k] ?? null,
    setSharedFn: (k, v) => { events.push([k, v]); store[k] = v; },
    catalog,
    writeFile: async () => { throw new Error("writeFile must not be called for worktree target"); },
  });

  assert.equal((await svc.inspect({ project: "/repo/sub", skills: ["sdd-triar"] })).available, false);
  assert.equal((await svc.ensure({ project: "/repo/sub", skills: ["sdd-triar"] })).ok, false);
  assert.equal((await svc.syncManifest({ project: "/repo/sub" })).skipped, true);

  off = false;
  const res = await svc.ensure({ project: "/repo/packages/api", bundles: ["sdd"], persist: true, target: "worktree" });
  assert.equal(res.ok, true);
  assert.equal(res.persisted, false);
  assert.equal(store["skill-bundles.job"], null);
  assert.ok(events.some(([k, v]) => k === "skill-bundles.job" && v?.project === "/repo"));
  const applyCall = catalog.calls.find((c) => c.op === "apply");
  assert.equal(applyCall.project, "/repo");
  assert.deepEqual(applyCall.extra, ["sdd-triar"]);
});

test("codereview_02/CR-01: ensure re-checks activeJob after resolveProjectContext without clearing other job", async () => {
  const store = { "skill-bundles.catalog": "me/cat" };
  const otherJob = { project: "/other", label: "sync all", at: Date.now() };
  const catalog = {
    ...makeCatalogStub(),
    gitRoot: async () => {
      store["skill-bundles.job"] = otherJob;
      return "/repo";
    },
  };
  const svc = createService({
    isOff: () => false,
    sharedFn: (k) => store[k] ?? null,
    setSharedFn: (k, v) => { store[k] = v; },
    catalog,
  });

  const res = await svc.ensure({ project: "/repo", skills: ["sdd-triar"] });
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /sync all/);
  assert.deepEqual(store["skill-bundles.job"], otherJob);
  assert.equal(catalog.calls.length, 0);
});
