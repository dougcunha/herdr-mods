import test from "node:test";
import assert from "node:assert/strict";
import {
  extractRoleConfigs, dedupeRoleChecks, validateModelSyntax, buildProbeCommand, runValidation,
} from "../mods/pilot/validate-models.mjs";

test("extractRoleConfigs uses pilot.* keys with defaultProvider fallback and dedupes probes", () => {
  const roles = extractRoleConfigs({
    "pilot.defaultProvider": "claude",
    "pilot.defaultModel": "sonnet",
    "pilot.strategyProvider": "claude",
    "pilot.strategyModel": "sonnet",
    "pilot.orchestratorProvider": "codex",
    "pilot.orchestratorModel": "gpt-5-codex",
    "pilot.reportProvider": "",
    "pilot.reportModel": "",
  });
  assert.equal(roles.length, 4);
  assert.equal(roles[3].provider, "claude");
  const checks = dedupeRoleChecks(roles);
  assert.equal(checks.length, 3);
  assert.deepEqual(checks[0].roles, ["Execution", "Strategy"]);
});

test("validateModelSyntax and buildProbeCommand enforce safe args", () => {
  assert.equal(validateModelSyntax("").ok, true);
  assert.equal(validateModelSyntax("sonnet-4.5").ok, true);
  assert.equal(validateModelSyntax("bad model!").ok, false);
  assert.deepEqual(buildProbeCommand("claude", ""), { bin: "claude", args: ["--version"] });
  assert.equal(buildProbeCommand("codex", "gpt-5-codex").bin, "codex");
});

test("runValidation reports success and failures using injected runner", async () => {
  const ok = await runValidation(
    { "pilot.defaultProvider": "claude", "pilot.defaultModel": "sonnet" },
    { runner: async () => ({ code: 0, stdout: "OK", stderr: "" }) },
  );
  assert.equal(ok.ok, true);
  assert.match(ok.text, /All valid/);

  const bad = await runValidation(
    { "pilot.defaultProvider": "claude", "pilot.defaultModel": "bad-model" },
    { runner: async () => ({ code: 1, stdout: "", stderr: "Unknown model bad-model" }) },
  );
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Unknown model/);
});
