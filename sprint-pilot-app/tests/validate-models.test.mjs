import test from "node:test";
import assert from "node:assert/strict";
import {
  validateModelSyntax,
  extractRoleConfigs,
  dedupeRoleChecks,
  buildProbeCommand,
  summarizeProbeOutput,
  runValidation,
} from "../mods/sprint-pilot/validate-models.mjs";

test("validateModelSyntax allows empty default and valid IDs, rejects spaces and unsafe chars", () => {
  assert.equal(validateModelSyntax("").ok, true);
  assert.equal(validateModelSyntax("sonnet").ok, true);
  assert.equal(validateModelSyntax("claude-sonnet-4-5-20250929").ok, true);
  assert.equal(validateModelSyntax("anthropic/claude-opus-4:latest").ok, true);
  assert.equal(validateModelSyntax("bad model name").ok, false);
  assert.equal(validateModelSyntax('opus"; rm -rf').ok, false);
});

test("extractRoleConfigs applies fallbacks and dedupeRoleChecks merges identical pairs", () => {
  const roles = extractRoleConfigs({
    "sprint-pilot.defaultAgent": "codex",
    "sprint-pilot.executionModel": "gpt-5",
    "sprint-pilot.strategyAgent": "codex",
    "sprint-pilot.strategyModel": "gpt-5",
    "sprint-pilot.orchestratorAgent": null,
    "sprint-pilot.orchestratorModel": "",
  });
  assert.deepEqual(roles, [
    { role: "Plan", provider: "codex", model: "gpt-5" },
    { role: "Orchestrator", provider: "codex", model: "" },
    { role: "Execution", provider: "codex", model: "gpt-5" },
  ]);

  const deduped = dedupeRoleChecks(roles);
  assert.equal(deduped.length, 2);
  assert.deepEqual(deduped[0].roles, ["Plan", "Execution"]);
  assert.deepEqual(deduped[1].roles, ["Orchestrator"]);
});

test("buildProbeCommand uses --version when model is empty and read-only minimal flags otherwise", () => {
  assert.deepEqual(buildProbeCommand("claude", ""), { bin: "claude", args: ["--version"] });
  const c = buildProbeCommand("claude", "sonnet");
  assert.equal(c.bin, "claude");
  assert.ok(c.args.includes("--model") && c.args.includes("sonnet") && c.args.includes("--no-session-persistence"));

  const x = buildProbeCommand("codex", "gpt-5-codex");
  assert.equal(x.bin, "codex");
  assert.ok(x.args.includes("exec") && x.args.includes("--sandbox") && x.args.includes("read-only"));

  assert.equal(summarizeProbeOutput("", "Error: unknown model foo-bar\nmore info", 1), "Error: unknown model foo-bar");
});

test("runValidation passes deduplicated valid pairs and reports syntax/provider/CLI errors clearly", async () => {
  let calls = 0;
  const okRes = await runValidation({
    "sprint-pilot.strategyAgent": "claude",
    "sprint-pilot.strategyModel": "sonnet",
    "sprint-pilot.orchestratorAgent": "claude",
    "sprint-pilot.orchestratorModel": "sonnet",
    "sprint-pilot.defaultAgent": "claude",
    "sprint-pilot.executionModel": "sonnet",
  }, {
    runner: async () => { calls++; return { code: 0, stdout: "OK", stderr: "" }; },
  });
  assert.equal(okRes.ok, true);
  assert.equal(calls, 1); // deduplicated across all 3 roles!
  assert.match(okRes.text, /Plan\/Orchestrator\/Execution: claude \(sonnet\) OK/);

  const badRes = await runValidation({
    "sprint-pilot.strategyAgent": "unknown-cli",
    "sprint-pilot.orchestratorAgent": "claude",
    "sprint-pilot.orchestratorModel": "bad model!",
    "sprint-pilot.defaultAgent": "claude",
    "sprint-pilot.executionModel": "claude-typo",
  }, {
    runner: async () => ({ code: 1, stdout: "", stderr: "Model 'claude-typo' does not exist" }),
  });
  assert.equal(badRes.ok, false);
  assert.match(badRes.error, /unsupported provider "unknown-cli"/);
  assert.match(badRes.error, /Invalid model name "bad model!"/);
  assert.match(badRes.error, /Model 'claude-typo' does not exist/);
});
