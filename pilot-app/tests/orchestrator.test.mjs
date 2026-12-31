import test from "node:test";
import assert from "node:assert/strict";
import { resolveAgentRunArgv, resolveProviderStartupArgs, buildOrchestratorBrief, resumeArgs, canPresetSession, findOrchestratorTerminal, capturedSession, resolveOrchestratorFolder, parseOrchestratorRepoSlug, resolveOrchestratorWorkspace } from "../mods/pilot/orchestrator-model.js";
import { createBatch, addTaskToBatch } from "../mods/pilot/model.js";

test("resolveAgentRunArgv picks installed match or clean fallback binary", () => {
  const installed = [{ key: "claude", run: ["C:/bin/claude.exe"] }];
  assert.deepEqual(resolveAgentRunArgv(installed, "claude"), { matchedKey: "claude", argv: ["C:/bin/claude.exe"] });
  assert.deepEqual(resolveAgentRunArgv(installed, "antigravity"), { matchedKey: "agy", argv: ["agy"] });
});

test("buildOrchestratorBrief empowers autonomous operation, decision logging, and task context", () => {
  const b = createBatch({ title: "Sprint Batch" });
  b.waves[0].pauseAfter = true;
  const task = addTaskToBatch(b, {
    source: "jira",
    key: "WIN-20",
    site: "s",
    title: "Ship feature",
    url: "https://acme.atlassian.net/browse/WIN-20",
    issueType: "Story",
    priority: "High",
    labels: ["backend", "billing"],
    description: "Add retry backoff for webhook delivery.\nKeep existing API contract intact.",
    repoRemote: "github.com/acme/app",
    fallbackOverride: [{ provider: "opencode", model: "deepseek", effort: "medium" }],
  });
  assert.ok(Array.isArray(b.decisions));
  assert.equal(b.decisions.length, 0);
  assert.equal(task.agent.fallbackOverride.length, 1);

  const brief = buildOrchestratorBrief({
    batch: b,
    batchFilePath: "C:/data/pilot/batches/b1.json",
    bridgeClientPath: "C:/mods/pilot/bridge-client.mjs",
    fallbackChain: [{ provider: "codex", model: "gpt-5-codex", effort: "high" }],
    allowedProviders: ["claude", "codex"],
  });
  assert.match(brief, /bridge-client\.mjs/);
  assert.match(brief, /bridge-client\.mjs" remove --repo "<path>" --path "<worktreePath>" \[--force\]/);
  assert.match(brief, /git status --porcelain --ignore-submodules=none/);
  assert.match(brief, /git push origin --delete <branch>/);
  assert.match(brief, /unmerged or shared\/protected remote branches/);
  assert.match(brief, /Pause after wave/);
  assert.match(brief, /WIN-20/);
  assert.match(brief, /codex.*gpt-5-codex/);
  assert.match(brief, /NEVER run raw `git worktree add`/);
  assert.match(brief, /origin\/main.*origin\/master.*base branch for features/i);
  assert.match(brief, /origin\/production\*.*ONLY.*hotfix/i);
  assert.match(brief, /## Agent Startup & Permission Flags \(Mandatory\)/);
  assert.match(brief, /`claude`: `--dangerously-skip-permissions`/);
  assert.match(brief, /`codex`: `--yolo`/);
  assert.match(brief, /Startup flags: `--dangerously-skip-permissions`/);
  assert.match(brief, /Autonomous Authority & Operating Mandate/);
  assert.match(brief, /NOT a message relay/);
  assert.match(brief, /Do \*\*NOT\*\* forward worker questions/);
  assert.match(brief, /Do \*\*NOT\*\* call `AskUserQuestion`/);
  assert.match(brief, /Pre-Authorized Autonomous Actions \(Never Ask\)/);
  assert.match(brief, /including modified submodules/);
  assert.match(brief, /starting a `share` child task in the same worktree/);
  assert.match(brief, /full test suite OOMs or hangs/);
  assert.match(brief, /hc read <addr> --lines 80/);
  assert.match(brief, /hc send <addr>/);
  assert.match(brief, /herdr-app do space\.close --id <spaceId> --confirmed true/);
  assert.match(brief, /herdr-app do tab\.close --id <tabId> --confirmed true/);
  assert.match(brief, /does \*\*NOT\*\* delete the git worktree or branch on disk/);
  assert.match(brief, /Respect issue-tracker transition rules/);
  assert.match(brief, /TASK-123/);
  assert.doesNotMatch(brief, /_lib/);
  assert.doesNotMatch(brief, /WIN-3730/);
  assert.doesNotMatch(brief.split("## Execution plan")[0], /--modo auto/);
  assert.doesNotMatch(brief, /## Team \/ Workspace Playbook/);
  assert.doesNotMatch(brief, /## Extra Orchestrator Instructions/);
  assert.match(brief, /Narrow Escalation Boundary/);
  assert.match(brief, /"decisions"/);
  assert.match(brief, /DEC-01/);
  assert.match(brief, /priority=High/);
  assert.match(brief, /labels=\[backend, billing\]/);
  assert.match(brief, /Fallback override: `opencode` \/ `deepseek` \(medium\)/);
  assert.match(brief, /Add retry backoff for webhook delivery\./);
  assert.match(brief, /https:\/\/acme\.atlassian\.net\/browse\/WIN-20/);
});

test("resolveProviderStartupArgs appends auto-approve flags unless overridden or disabled", () => {
  assert.deepEqual(resolveProviderStartupArgs("claude", []), ["--dangerously-skip-permissions"]);
  assert.deepEqual(resolveProviderStartupArgs("claude", ["--permission-mode", "acceptEdits"]), ["--permission-mode", "acceptEdits"]);
  assert.deepEqual(resolveProviderStartupArgs("claude", ["--dangerously-skip-permissions"]), ["--dangerously-skip-permissions"]);
  assert.deepEqual(resolveProviderStartupArgs("codex", []), ["--yolo"]);
  assert.deepEqual(resolveProviderStartupArgs("codex", ["--full-auto"]), ["--full-auto"]);
  assert.deepEqual(resolveProviderStartupArgs("copilot", []), ["--allow-all"]);
  assert.deepEqual(resolveProviderStartupArgs("agy", []), ["--dangerously-skip-permissions"]);
  assert.deepEqual(resolveProviderStartupArgs("opencode", []), ["--auto"]);
  assert.deepEqual(resolveProviderStartupArgs("claude", ["--verbose"], { autoApprove: false }), ["--verbose"]);
});

test("buildOrchestratorBrief enables PR auto-merge only for dedicated or last shared task", () => {
  const b = createBatch({ code: "PERMS", title: "Auto Merge Batch", autoMergePr: true });
  const t1 = addTaskToBatch(b, { source: "jira", key: "WIN-1", site: "s", title: "Parent" });
  addTaskToBatch(b, { source: "jira", key: "WIN-2", site: "s", title: "Child", worktreeMode: "share", shareWithTaskId: t1.id });
  addTaskToBatch(b, { source: "jira", key: "WIN-3", site: "s", title: "Dedicated" });

  const brief = buildOrchestratorBrief({
    batch: b,
    batchFilePath: "C:/data/pilot/batches/b2.json",
    bridgeClientPath: "C:/mods/pilot/bridge-client.mjs",
  });
  assert.match(brief, /Batch code \/ tab prefix: `\[PERMS\]`/);
  assert.match(brief, /Tab & space naming:\*\* Prefix EVERY worker tab/);
  assert.match(brief, /Tab \/ space name: `\[PERMS\] WIN-1`/);
  assert.match(brief, /Auto-merge PR: ENABLED/);
  assert.match(brief, /gh pr merge <url> --auto --merge/);
  assert.match(brief, /Auto-merge PR: NO \(shared worktree has later task\(s\): WIN-2\)/);
  assert.match(brief, /Auto-merge PR: YES \(last task sharing this worktree\)/);
  assert.match(brief, /Auto-merge PR: YES \(dedicated worktree\)/);
});

const orch = { sessionId: "abc", terminalAddress: "t1", provider: "claude", folder: "C:/data/pilot" };
const term = (patch = {}) => ({ address: "t1", state: "live", status: "done", cwd: "C:\\data\\pilot", labels: {}, ...patch });

test("resumeArgs covers the providers that can resume", () => {
  assert.deepEqual(resumeArgs("claude", "s1"), ["--resume", "s1"]);
  assert.deepEqual(resumeArgs("codex", "s1"), ["resume", "s1"]);
  assert.deepEqual(resumeArgs("antigravity", "s1"), ["--conversation", "s1"]);
  assert.deepEqual(resumeArgs("opencode", "s1"), ["--session", "s1"]);
  assert.equal(resumeArgs("copilot", "s1"), null);
  assert.equal(resumeArgs("claude", ""), null);
});

test("canPresetSession is for Claude without a resume flag", () => {
  assert.equal(canPresetSession("claude", ["--model", "opus"]), true);
  assert.equal(canPresetSession("claude", ["--continue"]), false);
  assert.equal(canPresetSession("codex", []), false);
});

test("findOrchestratorTerminal wants a live agent and prefers the session label", () => {
  assert.equal(findOrchestratorTerminal([term()], orch).address, "t1");
  assert.equal(findOrchestratorTerminal([term({ state: "finished" })], orch), null);
  assert.equal(findOrchestratorTerminal([term({ status: undefined })], orch), null, "a bare shell");
  assert.equal(findOrchestratorTerminal([term({ cwd: "D:/other" })], orch), null);
  const again = term({ address: "t9", labels: { "resume.session": "abc" } });
  assert.equal(findOrchestratorTerminal([term(), again], orch).address, "t9");
  assert.equal(findOrchestratorTerminal([term()], null), null);
});

test("capturedSession takes a new label of the same agent only", () => {
  const labels = (session, agent = "claude") => term({ labels: { "resume.session": session, "resume.agent": agent } });
  assert.deepEqual(capturedSession([labels("new")], orch), { sessionId: "new", provider: "claude" });
  assert.deepEqual(capturedSession([labels("x", "codex")], { terminalAddress: "t1" }), { sessionId: "x", provider: "codex" });
  assert.equal(capturedSession([labels("abc")], orch), null);
  assert.equal(capturedSession([labels("new", "codex")], orch), null);
  assert.equal(capturedSession([term()], orch), null, "an empty label keeps the saved id");
  assert.equal(capturedSession([labels("new")], null), null);
});

test("resolveOrchestratorFolder falls back, expands ~, strips quotes and trailing slashes", () => {
  const fb = "C:/Users/dougc/.config/herdr-app/data/pilot";
  assert.equal(resolveOrchestratorFolder("", "C:\\Users\\dougc", fb), fb);
  assert.equal(resolveOrchestratorFolder(null, "C:\\Users\\dougc", fb), fb);
  assert.equal(resolveOrchestratorFolder("   ", "C:\\Users\\dougc", fb), fb);
  assert.equal(resolveOrchestratorFolder('""', "C:\\Users\\dougc", fb), fb);

  assert.equal(resolveOrchestratorFolder("~", "C:\\Users\\dougc", fb), "C:/Users/dougc");
  assert.equal(resolveOrchestratorFolder("~/", "C:\\Users\\dougc", fb), "C:/Users/dougc");
  assert.equal(resolveOrchestratorFolder("~/skills/orch", "C:\\Users\\dougc", fb), "C:/Users/dougc/skills/orch");
  assert.equal(resolveOrchestratorFolder("~\\skills\\orch\\", "C:\\Users\\dougc\\", fb), "C:/Users/dougc/skills/orch");
  assert.equal(resolveOrchestratorFolder("~/skills/orch", "/home/dev/", fb), "/home/dev/skills/orch");
  assert.equal(resolveOrchestratorFolder("~", "", fb), "~");

  assert.equal(resolveOrchestratorFolder("D:\\skills\\orch\\", "C:\\Users\\dougc", fb), "D:/skills/orch");
  assert.equal(resolveOrchestratorFolder("D:/skills/orch///", "C:\\Users\\dougc", fb), "D:/skills/orch");
  assert.equal(resolveOrchestratorFolder("D:\\", "C:\\Users\\dougc", fb), "D:/");
  assert.equal(resolveOrchestratorFolder("/", "/home/dev", fb), "/");

  assert.equal(resolveOrchestratorFolder('"D:\\skills\\orch"', "C:\\Users\\dougc", fb), "D:/skills/orch");
  assert.equal(resolveOrchestratorFolder("'~/orch'", "C:\\Users\\dougc", fb), "C:/Users/dougc/orch");
});

test("parseOrchestratorRepoSlug parses GitHub slugs and URLs and rejects invalid values", () => {
  assert.equal(parseOrchestratorRepoSlug("ColibriAgile/pilot-orchestrator"), "ColibriAgile/pilot-orchestrator");
  assert.equal(parseOrchestratorRepoSlug("https://github.com/ColibriAgile/pilot-orchestrator"), "ColibriAgile/pilot-orchestrator");
  assert.equal(parseOrchestratorRepoSlug("https://github.com/ColibriAgile/pilot-orchestrator.git/"), "ColibriAgile/pilot-orchestrator");
  assert.equal(parseOrchestratorRepoSlug("git@github.com:ColibriAgile/pilot-orchestrator.git"), "ColibriAgile/pilot-orchestrator");
  assert.equal(parseOrchestratorRepoSlug("not-a-repo"), null);
  assert.equal(parseOrchestratorRepoSlug("a/b/c"), null);
  assert.equal(parseOrchestratorRepoSlug("../evil"), null);
  assert.equal(parseOrchestratorRepoSlug(""), null);
});

test("resolveOrchestratorWorkspace prioritizes local folder, then repo cache, then fallback", () => {
  const opts = {
    homeDir: "C:\\Users\\dougc",
    cacheRoot: "C:\\Users\\dougc\\.config\\herdr-app\\cache\\pilot\\",
    fallbackDir: "C:/Users/dougc/.config/herdr-app/data/pilot",
  };
  assert.deepEqual(
    resolveOrchestratorWorkspace({ ...opts, repo: "owner/repo", folder: "~/custom" }),
    { mode: "local", folder: "C:/Users/dougc/custom", repoSlug: null },
  );
  assert.deepEqual(
    resolveOrchestratorWorkspace({ ...opts, repo: "https://github.com/owner/repo.git", folder: "" }),
    { mode: "repo", folder: "C:/Users/dougc/.config/herdr-app/cache/pilot/owner/repo", repoSlug: "owner/repo" },
  );
  const bad = resolveOrchestratorWorkspace({ ...opts, repo: "bad/path/extra", folder: "" });
  assert.equal(bad.mode, "invalid_repo");
  assert.equal(bad.folder, opts.fallbackDir);
  assert.match(bad.error, /Invalid Orchestrator workspace repo/);
  assert.deepEqual(
    resolveOrchestratorWorkspace({ ...opts, repo: "", folder: "" }),
    { mode: "default", folder: opts.fallbackDir, repoSlug: null },
  );
});

test("buildOrchestratorBrief includes playbook and extra instructions when provided", () => {
  const b = createBatch({ title: "Playbook Batch" });
  const brief = buildOrchestratorBrief({
    batch: b,
    batchFilePath: "C:/data/pilot/batches/b3.json",
    bridgeClientPath: "C:/mods/pilot/bridge-client.mjs",
    playbook: "- Keep Jira issues in `In Progress` until package build finishes.",
    playbookPath: "C:/cache/pilot/team/orch/ORCHESTRATOR.md",
    extraInstructions: "Prefer targeted tests when full suite exceeds memory limits.",
  });
  assert.match(brief, /## Team \/ Workspace Playbook/);
  assert.match(brief, /Source: `C:\/cache\/pilot\/team\/orch\/ORCHESTRATOR\.md`/);
  assert.match(brief, /Keep Jira issues in `In Progress`/);
  assert.match(brief, /## Extra Orchestrator Instructions/);
  assert.match(brief, /Prefer targeted tests when full suite exceeds memory limits\./);
  assert.doesNotMatch(brief, /## Worker Instructions/);
  assert.ok(brief.indexOf("## Team / Workspace Playbook") < brief.indexOf("## Mandatory Guardrails"));
  assert.ok(brief.indexOf("## Extra Orchestrator Instructions") < brief.indexOf("## Mandatory Guardrails"));

  const withWorker = buildOrchestratorBrief({
    batch: b,
    batchFilePath: "C:/data/pilot/batches/b3.json",
    bridgeClientPath: "C:/mods/pilot/bridge-client.mjs",
    workerPlaybook: "- Always commit modified submodules.",
    workerPlaybookPath: "C:/cache/pilot/team/orch/WORKER.md",
    workerInstructions: "Never merge unverified PRs.",
  });
  assert.match(withWorker, /## Worker Instructions \(apply to every worker\)/);
  assert.match(withWorker, /Source: `C:\/cache\/pilot\/team\/orch\/WORKER\.md`/);
  assert.match(withWorker, /Always commit modified submodules\./);
  assert.match(withWorker, /Never merge unverified PRs\./);
  assert.ok(withWorker.indexOf("## Worker Instructions") < withWorker.indexOf("## Mandatory Guardrails"));
});
