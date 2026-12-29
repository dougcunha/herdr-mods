import test from "node:test";
import assert from "node:assert/strict";
import {
  parseFallbackChain, detectRateLimit, nextFallbackProfile, buildContinuationPrompt,
} from "../mods/pilot/fallback-model.js";

test("detectRateLimit matches common quota/429 messages and ignores normal output", () => {
  assert.equal(detectRateLimit("All tests passed.\nBuilt in 3s."), null);
  assert.equal(detectRateLimit("HTTP 429: Too Many Requests")?.id, "http_429");
  assert.equal(detectRateLimit("Error: rate limit exceeded for model")?.id, "rate_limit");
  assert.equal(detectRateLimit("You have hit your usage limit. Resets at 4pm.")?.id, "out_of_credits");
  assert.equal(detectRateLimit("API error: 529 overloaded_error")?.id, "overloaded");
});

test("parseFallbackChain and nextFallbackProfile respect override and exhaustion", () => {
  const globalChain = parseFallbackChain('[{"provider":"codex","model":"gpt-5-codex","effort":"high"},{"provider":"antigravity","model":"gemini-pro"}]');
  assert.equal(globalChain.length, 2);
  assert.equal(globalChain[1].provider, "agy");

  const task = { agent: { provider: "claude", fallbackOverride: null }, runtime: { fallbackIndex: 0 } };
  const f1 = nextFallbackProfile(task, globalChain);
  assert.equal(f1.profile.provider, "codex");
  assert.equal(f1.nextIndex, 1);

  task.runtime.fallbackIndex = 2;
  assert.equal(nextFallbackProfile(task, globalChain), null);

  task.agent.fallbackOverride = [{ provider: "opencode", model: "openai/gpt-5" }];
  task.runtime.fallbackIndex = 0;
  assert.equal(nextFallbackProfile(task, globalChain).profile.provider, "opencode");

  const prompt = buildContinuationPrompt({
    task: { title: "Fix auth", command: { text: "/sdd-triar --jira WIN-5" } },
    previousProfile: { provider: "claude", model: "sonnet" },
    reason: "429 rate limit",
    gitStatus: "M src/auth.js",
    gitDiffStat: "src/auth.js | 12 ++++++",
  });
  assert.match(prompt, /claude \/ sonnet/);
  assert.match(prompt, /\/sdd-triar --jira WIN-5/);
  assert.match(prompt, /M src\/auth\.js/);
});
