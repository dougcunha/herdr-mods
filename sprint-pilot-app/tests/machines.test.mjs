import test from "node:test";
import assert from "node:assert/strict";
import {
  parseExcludedMachines,
  parseJsonMap,
  detectRepoOsFromSignals,
  isMachineCompatible,
  suggestMachineForTrack,
  assignSuggestedMachines,
  setTrackMachine,
  clearTrackMachinePin,
} from "../mods/sprint-pilot/machines-model.js";

test("parseExcludedMachines and parseJsonMap handle edge cases", () => {
  const ex = parseExcludedMachines("prod-box, RasPi\nBuild-Server");
  assert.equal(ex.has("prod-box"), true);
  assert.equal(ex.has("raspi"), true);
  assert.equal(ex.has("build-server"), true);
  assert.equal(ex.has("local"), false);

  assert.deepEqual(parseJsonMap('{"pos":"windows"}'), { pos: "windows" });
  assert.deepEqual(parseJsonMap("not-json"), {});
  assert.deepEqual(parseJsonMap(""), {});
});

test("detectRepoOsFromSignals distinguishes Delphi, Windows .NET, cross-platform .NET, Xcode, and explicit rules", () => {
  assert.equal(detectRepoOsFromSignals({ files: ["POS.dpr", "Main.dfm"] }).osRequirement, "windows");
  assert.equal(detectRepoOsFromSignals({ files: ["POS.dpr"] }).stack, "Delphi");

  assert.equal(
    detectRepoOsFromSignals({ files: ["App.csproj"], csprojContents: ["<TargetFramework>net48</TargetFramework>"] }).osRequirement,
    "windows",
  );
  assert.equal(
    detectRepoOsFromSignals({ files: ["App.csproj"], csprojContents: ["<TargetFramework>net8.0-windows</TargetFramework>"] }).osRequirement,
    "windows",
  );
  assert.equal(
    detectRepoOsFromSignals({ files: ["PIS.csproj"], csprojContents: ["<TargetFramework>net8.0</TargetFramework>"] }).osRequirement,
    "any",
  );
  assert.equal(
    detectRepoOsFromSignals({ files: ["PIS.csproj"], csprojContents: ["<TargetFramework>net8.0</TargetFramework>"] }).stack,
    ".NET",
  );
  assert.equal(detectRepoOsFromSignals({ files: ["iOS.xcodeproj/project.pbxproj"] }).osRequirement, "macos");
  assert.equal(
    detectRepoOsFromSignals({ files: ["POS.dpr"], repoName: "pos", rules: { pos: "any" } }).osRequirement,
    "any",
  );
});

test("isMachineCompatible enforces excluded, offline, repo presence, and OS requirement", () => {
  const winRepo = { name: "pos", repoRemote: "github.com/example/pos", osRequirement: "windows", stack: "Delphi" };
  const pisRepo = { name: "pis", repoRemote: "github.com/example/pis", osRequirement: "any", stack: ".NET" };

  const win = { id: "local", os: "windows", online: true, excluded: false, repos: [winRepo, pisRepo] };
  const lnx = { id: "linux-dev", os: "linux", online: true, excluded: false, repos: [winRepo, pisRepo] };
  const off = { id: "mac", os: "macos", online: false, excluded: false, repos: [pisRepo] };
  const excl = { id: "prod", os: "linux", online: true, excluded: true, repos: [pisRepo] };

  assert.equal(isMachineCompatible(win, winRepo).compatible, true);
  assert.equal(isMachineCompatible(lnx, winRepo).compatible, false);
  assert.match(isMachineCompatible(lnx, winRepo).reason, /Requires windows/);
  assert.equal(isMachineCompatible(lnx, pisRepo).compatible, true);
  assert.equal(isMachineCompatible(off, pisRepo).compatible, false);
  assert.equal(isMachineCompatible(excl, pisRepo).compatible, false);
  assert.equal(isMachineCompatible({ ...lnx, repos: [] }, pisRepo).compatible, false);
});

test("assignSuggestedMachines keeps Windows+Delphi on Windows, balances .NET onto Linux, and respects pins", () => {
  const repoCatalog = [
    { name: "pos", repoRemote: "github.com/example/pos", osRequirement: "windows", stack: "Delphi" },
    { name: "pis", repoRemote: "github.com/example/pis", osRequirement: "any", stack: ".NET" },
  ];
  const machines = [
    { id: "local", name: "local", label: "This machine", os: "windows", online: true, excluded: false, workingAgents: 1, limit: 4, repos: repoCatalog },
    { id: "linux-dev", name: "linux-dev", label: "linux-dev", os: "linux", online: true, excluded: false, workingAgents: 0, limit: 3, repos: [repoCatalog[1]] },
    { id: "prod", name: "prod", label: "prod", os: "linux", online: true, excluded: true, workingAgents: 0, limit: 5, repos: repoCatalog },
  ];
  const plan = {
    waves: [{
      id: "wave-1",
      tracks: [
        { id: "tr-pos", name: "POS", repoRemote: "github.com/example/pos", steps: [{ id: "s1", workItemId: "jira:P-1" }] },
        { id: "tr-pis", name: "PIS", repoRemote: "github.com/example/pis", steps: [{ id: "s2", workItemId: "jira:P-2" }] },
      ],
    }],
  };

  const assigned = assignSuggestedMachines(plan, { machines, repoCatalog });
  assert.equal(assigned.waves[0].tracks[0].machine, null); // POS stays local (Windows)
  assert.equal(assigned.waves[0].tracks[1].machine, "linux-dev"); // PIS balanced onto Linux!

  const pinned = setTrackMachine(assigned, "tr-pis", "local");
  assert.equal(pinned.waves[0].tracks[1].machinePinned, true);
  const rebalanced = assignSuggestedMachines(pinned, { machines, repoCatalog });
  assert.equal(rebalanced.waves[0].tracks[1].machine, null); // stayed pinned on local

  const cleared = clearTrackMachinePin(rebalanced, "tr-pis");
  const again = assignSuggestedMachines(cleared, { machines, repoCatalog });
  assert.equal(again.waves[0].tracks[1].machine, "linux-dev");

  const check = suggestMachineForTrack(plan.waves[0].tracks[0], { machines, repoCatalog });
  assert.equal(check.candidates.some((c) => c.id === "prod"), false); // excluded never listed
});
