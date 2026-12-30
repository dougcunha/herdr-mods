import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validateBridgeRequest, selectBridgeChoice, isSubmoduleRemoveRefusal } from "../mods/powermods-core/bridge-helpers.js";
import { parseCliArgs, requestBridge } from "../../pilot-app/mods/pilot/bridge-client.mjs";

test("validateBridgeRequest accepts valid create/remove/list and rejects invalid or expired requests", () => {
  const now = 1_700_000_000_000;
  const okCreate = validateBridgeRequest({
    id: "br_test_01",
    action: "create",
    repo: "D:/MyProjects/app",
    branch: "agent/PROJ-1",
    base: "origin/main",
    name: "PROJ-1",
    createdAt: now - 500,
  }, now);
  assert.equal(okCreate.ok, true);
  assert.equal(okCreate.req.select, false);
  assert.equal(okCreate.req.waitSetup, true);

  const okRemove = validateBridgeRequest({
    id: "br_test_02",
    action: "remove",
    repo: "D:/MyProjects/app",
    path: "D:/wt/app",
    force: true,
    closeSpace: false,
    createdAt: now,
  }, now);
  assert.equal(okRemove.ok, true);
  assert.equal(okRemove.req.force, true);
  assert.equal(okRemove.req.closeSpace, false);

  const okList = validateBridgeRequest({ id: "br_test_03", action: "list", repo: "D:/MyProjects/app", createdAt: now }, now);
  assert.equal(okList.ok, true);

  assert.equal(validateBridgeRequest({ id: "bad", action: "create", createdAt: now }, now).ok, false);
  assert.equal(validateBridgeRequest({ id: "br_exp_01", action: "list", repo: "D:/app", createdAt: now - 90_000 }, now).ok, false);
  const okRemote = validateBridgeRequest({ id: "br_rem_01", action: "list", repo: "/home/dev/app", on: "linux-dev", createdAt: now }, now);
  assert.equal(okRemote.ok, true);
  assert.equal(okRemote.req.on, "linux-dev");
  const okLocalAlias = validateBridgeRequest({ id: "br_rem_02", action: "list", repo: "D:/app", on: "local", createdAt: now }, now);
  assert.equal(okLocalAlias.ok, true);
  assert.equal(okLocalAlias.req.on, null);
  assert.equal(validateBridgeRequest({ id: "br_rem_03", action: "list", repo: "D:/app", on: "bad name!", createdAt: now }, now).ok, false);
  assert.equal(validateBridgeRequest({ id: "br_nob_01", action: "create", repo: "D:/app", createdAt: now }, now).ok, false);
  assert.equal(validateBridgeRequest({ id: "br_act_01", action: "exec", repo: "D:/app", createdAt: now }, now).ok, false);
});

test("selectBridgeChoice prefers local, then remote, then base hint or highlighted branch", () => {
  const branches = [
    { ref: "refs/heads/main", name: "main", oid: "aaa" },
    { ref: "refs/remotes/origin/main", name: "main", remote: "origin", oid: "bbb", highlight: true },
    { ref: "refs/remotes/origin/release", name: "release", remote: "origin", oid: "ccc" },
    { ref: "refs/heads/agent/local", name: "agent/local", upstream: "refs/remotes/origin/agent/local", oid: "ddd" },
    { ref: "refs/remotes/origin/agent/local", name: "agent/local", remote: "origin", oid: "eee" },
    { ref: "refs/remotes/origin/agent/remote-only", name: "agent/remote-only", remote: "origin", oid: "fff" },
  ];

  const cLocal = selectBridgeChoice(branches, "agent/local");
  assert.equal(cLocal.mode, "continue");
  assert.equal(cLocal.localOid, "ddd");
  assert.equal(cLocal.ref, "refs/remotes/origin/agent/local");

  const cRemote = selectBridgeChoice(branches, "agent/remote-only");
  assert.equal(cRemote.mode, "continue");
  assert.equal(cRemote.ref, "refs/remotes/origin/agent/remote-only");
  assert.equal(cRemote.oid, "fff");

  const cHint = selectBridgeChoice(branches, "agent/new-1", "release");
  assert.equal(cHint.mode, "new");
  assert.equal(cHint.ref, "refs/remotes/origin/release");

  const cDef = selectBridgeChoice(branches, "agent/new-2");
  assert.equal(cDef.mode, "new");
  assert.equal(cDef.ref, "refs/remotes/origin/main");

  assert.throws(() => selectBridgeChoice([], "agent/x"), /No git base branch/);

  const prodHighlighted = [
    { ref: "refs/remotes/origin/production", name: "production", remote: "origin", oid: "p1", highlight: true },
    { ref: "refs/remotes/origin/master", name: "master", remote: "origin", oid: "m1" },
  ];
  assert.equal(selectBridgeChoice(prodHighlighted, "agent/feat-1").ref, "refs/remotes/origin/master");
  assert.equal(selectBridgeChoice(prodHighlighted, "hotfix/BUG-1", "origin/production").ref, "refs/remotes/origin/production");
});

test("isSubmoduleRemoveRefusal matches Git submodule removal errors only", () => {
  assert.equal(isSubmoduleRemoveRefusal("fatal: working trees containing submodules cannot be moved or removed"), true);
  assert.equal(isSubmoduleRemoveRefusal("fatal: submodule cannot be removed"), true);
  assert.equal(isSubmoduleRemoveRefusal("fatal: '/wt' contains modified or untracked files"), false);
  assert.equal(isSubmoduleRemoveRefusal("Permission denied"), false);
});

test("bridge-client.mjs parses CLI args, completes round-trip, and reports pickup timeout", async (t) => {
  const parsed = parseCliArgs(["create", "--repo", "D:/MyProjects/app", "--branch", "agent/P-1", "--base", "main", "--no-wait-setup"]);
  assert.equal(parsed.req.action, "create");
  assert.equal(parsed.req.branch, "agent/P-1");
  assert.equal(parsed.req.waitSetup, false);
  const parsedRemote = parseCliArgs(["create", "--on", "linux-dev", "--repo", "/home/dev/app", "--branch", "agent/P-2"]);
  assert.equal(parsedRemote.req.on, "linux-dev");
  assert.equal(parsedRemote.req.repo, "/home/dev/app");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-bridge-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // Mock PowerMods Core responder
  const timer = setInterval(() => {
    for (const f of fs.readdirSync(dir)) {
      if (!f.startsWith("req-") || !f.endsWith(".json")) continue;
      const reqPath = path.join(dir, f);
      const req = JSON.parse(fs.readFileSync(reqPath, "utf8"));
      fs.unlinkSync(reqPath);
      fs.writeFileSync(
        path.join(dir, `res-${req.id}.json`),
        JSON.stringify({ id: req.id, ok: true, path: "C:/wt/app", spaceId: "s9", branch: req.branch }),
      );
    }
  }, 40);
  t.after(() => clearInterval(timer));

  const res = await requestBridge({ action: "create", repo: "D:/app", branch: "agent/P-1" }, {
    bridgeDir: dir,
    pollMs: 30,
    pickupTimeoutMs: 1000,
    timeoutMs: 3000,
  });
  assert.equal(res.ok, true);
  assert.equal(res.spaceId, "s9");
  assert.equal(fs.readdirSync(dir).length, 0);

  clearInterval(timer);
  await assert.rejects(
    () => requestBridge({ action: "list", repo: "D:/app" }, { bridgeDir: dir, pollMs: 30, pickupTimeoutMs: 150, timeoutMs: 1000 }),
    /did not pick up the bridge request/,
  );
  assert.equal(fs.readdirSync(dir).length, 0);
});
