// Task launching through PowerMods Core (`worktrees().create()`).
// Never calls `git worktree add` directly.

import { run, spaces, panes, knownAgents, exec, notify, shared, home as localHome, window as appWindow } from "herdr";
import { worktrees, globalAgentArgs } from "./core.js";
import { detectAccounts, buildAgentLaunch } from "./agent-accounts.js";
import { resolveAgentRunArgv, resolveProviderStartupArgs } from "./orchestrator-model.js";
import { buildContinuationPrompt } from "./fallback-model.js";
import { pickBaseBranch, isTaskEligibleForAutoMerge, formatBatchTabName, findRepoPath, appendWorkerInstructions } from "./model.js";
import { codexRewriteFor } from "./skill-check-model.js";
import { skillParams, inspectSkills, linkSkills } from "./skill-launch.js";
import { readWorkspaceConfig } from "./workspace.js";

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const isWin = () => { try { return appWindow().platform === "windows"; } catch { return false; } };

function providerExtraArgs(provider, model, effort) {
  const out = [];
  const p = String(provider ?? "").toLowerCase();
  const m = String(model ?? "").trim();
  const e = String(effort ?? "").trim();
  if (p === "codex") {
    if (m) out.push("-m", m);
    if (e) out.push("-c", `model_reasoning_effort=${e}`);
  } else if (p === "opencode") {
    if (m) out.push("-m", m);
  } else {
    if (m) out.push("--model", m);
    if (e && p === "claude") out.push("--effort", e);
  }
  return out;
}

async function resolveHome(on) {
  if (!on) return localHome() || null;
  const r = await exec("sh", ["-c", 'h=$HOME; command -v cygpath >/dev/null 2>&1 && h=$(cygpath -m "$h"); printf %s "$h"'], { on }).catch(() => null);
  return r?.code === 0 ? r.stdout.trim() : null;
}

async function findAccount(provider, accountDir, on, homeDir) {
  if (!accountDir) return null;
  const accounts = await detectAccounts(on, homeDir).catch(() => []);
  const want = norm(accountDir);
  return accounts.find((a) => a.agent === provider && (norm(a.dir) === want || norm(a.label) === want)) ?? null;
}

export async function buildLaunchSpec(profile, prompt, on = null, skillPlan = null) {
  const provider = String(profile?.provider || "claude").trim().toLowerCase();
  const all = await knownAgents({ on }).catch(() => []);
  const { matchedKey, argv: baseArgv } = resolveAgentRunArgv(all, provider);
  const agent = { key: matchedKey || provider, run: baseArgv };
  const extra = providerExtraArgs(provider, profile?.model, profile?.effort);
  const homeDir = await resolveHome(on);
  const account = await findAccount(agent.key, profile?.accountDir, on, homeDir);
  const k = String(agent.key || "").toLowerCase();
  const direct = globalAgentArgs(k);
  const rawGlobals = direct?.length
    ? direct
    : k === "agy" ? (globalAgentArgs("antigravity") ?? [])
      : k === "antigravity" ? (globalAgentArgs("agy") ?? []) : [];
  const autoApprove = shared("pilot.autoApprovePermissions") !== false;
  const globals = resolveProviderStartupArgs(agent.key, rawGlobals, { autoApprove });
  // Codex calls a skill with `$name`. The task keeps `/name`, so a fallback to an other agent still works.
  const { text } = codexRewriteFor(prompt, agent.key, skillPlan);
  return await buildAgentLaunch(agent, extra, text, account, on, homeDir, globals);
}

/** Build the explicit `choice` required by PowerMods Core API v2+. */
export async function resolveChoice(repo, branch, baseHint = "", preset = "work", on = null) {
  const catalog = await worktrees().bases(repo, on);
  const branches = catalog?.branches ?? [];
  const local = branches.find((b) => !b.remote && b.ref === `refs/heads/${branch}`);
  if (local) {
    const peer = branches.find((b) => b.ref === local.upstream)
      ?? branches.find((b) => b.remote === "origin" && b.name === branch)
      ?? branches.find((b) => b.remote && b.name === branch);
    const target = peer ?? local;
    return {
      mode: "continue",
      branch,
      localOid: local.oid,
      ref: target.ref,
      oid: target.oid,
      remote: target.remote,
      name: target.name,
      offline: Boolean(target.offline),
    };
  }
  const remote = branches.find((b) => b.remote === "origin" && b.name === branch)
    ?? branches.find((b) => b.remote && b.name === branch);
  if (remote) {
    return {
      mode: "continue",
      branch,
      ref: remote.ref,
      oid: remote.oid,
      remote: remote.remote,
      name: remote.name,
      offline: Boolean(remote.offline),
    };
  }
  const base = pickBaseBranch(branches, { baseHint, preset });
  if (!base) throw new Error(`No git base branch found in ${repo}.`);
  return {
    mode: "new",
    ref: base.ref,
    oid: base.oid,
    remote: base.remote,
    name: base.name,
    offline: Boolean(base.offline),
  };
}

// A skill that did not link never fails a task: the agent starts and the person is told.
function warnSkills(error) {
  if (error) notify({ title: "Skills link warning", body: error, level: "warning", timeout: 6000 });
}

function tabLabel(batch, task) {
  const raw = task.key || task.title || task.id;
  return batch ? formatBatchTabName(batch, raw, 32) : String(raw).slice(0, 28);
}

/** Launch a single task (handles `new` via PowerMods Core, `existing`, and `share`). */
export async function launchTask({ batch, task, repoCatalog = [], select = false, waitMs = null }) {
  const on = task.machine && task.machine !== "local" ? task.machine : null;
  const wt = task.worktree ?? {};
  const baseCommand = task.command?.text || `Work on ${task.title || task.key || task.id}.`;
  let prompt = baseCommand;
  if (batch?.autoMergePr) {
    const elig = isTaskEligibleForAutoMerge(batch, task);
    if (elig.eligible) {
      prompt += `\n\nAuto-merge PR is enabled for this task (${elig.reason}): once implementation and tests pass, commit, push the branch, open a PR to the base branch, and enable GitHub PR auto-merge (\`gh pr merge --auto --merge\`, or merge once checks pass). Follow any issue-tracker rules in the worker instructions or repository AGENTS.md.`;
    } else if (elig.blockingKeys.length > 0) {
      prompt += `\n\nNote: this worktree is shared with later task(s) (${elig.blockingKeys.join(", ")}). Commit your changes locally on this branch when done and do NOT merge the PR yet — the final task using this worktree will push and enable auto-merge.`;
    }
  }
  const liveSpaces = new Map((spaces() ?? []).map((s) => [s.id, s]));
  const skills = skillParams(task, batch, repoCatalog, (id) => liveSpaces.get(id)?.folder);
  const skillPlan = await inspectSkills({ ...skills, prompt: baseCommand, choices: task.skillChoices });
  const wsCfg = await readWorkspaceConfig();
  prompt = appendWorkerInstructions(prompt, wsCfg);
  const spec = await buildLaunchSpec(task.agent, prompt, on, skillPlan);
  const name = tabLabel(batch, task);

  if (wt.mode === "existing") {
    let spaceId = wt.existingSpaceId;
    if (!spaceId && wt.existingPath) {
      const target = norm(wt.existingPath);
      const hit = (panes() ?? []).find((p) => norm(p.cwd) === target);
      const sp = hit?.tab ? (spaces() ?? []).find((s) => s.tabs?.some((tb) => tb.id === hit.tab)) : null;
      spaceId = sp?.id || "";
    }
    if (!spaceId || !liveSpaces.has(spaceId)) {
      throw new Error("Selected existing space is no longer open.");
    }
    warnSkills(await linkSkills(skillPlan, skills));
    const existingTabs = spaceTabIds(spaceId);
    const excludeTabIds = [...new Set([...(task.runtime?.previousTabIds ?? []), ...existingTabs])];
    const beforePanes = new Set((panes() ?? []).map((p) => p.pane));
    run("tab.new", { space: spaceId, name, ...spec, focus: select });
    const newPane = await waitForNewPane(beforePanes, spaceId, { waitMs, excludeTabIds });
    task.runtime = {
      ...task.runtime,
      createdByPilot: false,
      spaceId,
      worktreePath: wt.existingPath || "",
      tabId: newPane?.tab || "",
      terminalAddress: newPane?.terminal || "",
      previousTabIds: excludeTabIds,
      startedAt: new Date().toISOString(),
      launchedAt: new Date().toISOString(),
      attempts: (task.runtime?.attempts ?? 0) + 1,
      lastError: "",
    };
    task.status = "running";
    return { mode: "existing", spaceId, pane: newPane };
  }

  if (wt.mode === "share") {
    const parent = (batch.tasks ?? []).find((t) => t.id === wt.shareWithTaskId);
    const spaceId = parent?.runtime?.spaceId;
    if (!parent || !spaceId || !liveSpaces.has(spaceId)) {
      throw new Error("Parent task worktree/space is not available to share.");
    }
    warnSkills(await linkSkills(skillPlan, { ...skills, project: parent.runtime.worktreePath || skills.project }));
    const existingTabs = spaceTabIds(spaceId);
    const excludeTabIds = [...new Set([...(task.runtime?.previousTabIds ?? []), ...existingTabs])];
    const beforePanes = new Set((panes() ?? []).map((p) => p.pane));
    run("tab.new", { space: spaceId, name, ...spec, focus: select });
    const newPane = await waitForNewPane(beforePanes, spaceId, { waitMs, excludeTabIds });
    task.runtime = {
      ...task.runtime,
      createdByPilot: false,
      spaceId,
      worktreePath: parent.runtime.worktreePath || "",
      branch: parent.runtime.branch || "",
      baseBranch: parent.runtime.baseBranch || "",
      tabId: newPane?.tab || "",
      terminalAddress: newPane?.terminal || "",
      previousTabIds: excludeTabIds,
      startedAt: new Date().toISOString(),
      launchedAt: new Date().toISOString(),
      attempts: (task.runtime?.attempts ?? 0) + 1,
      lastError: "",
    };
    task.status = "running";
    return { mode: "share", spaceId, pane: newPane };
  }

  const repoPath = findRepoPath(task, repoCatalog, on);
  if (!repoPath) {
    throw new Error(`No local checkout found for "${task.repoRemote || task.title}". Pick a repository first.`);
  }
  const branch = wt.branch || `agent/${task.key || task.id}`;
  const choice = await resolveChoice(repoPath, branch, wt.baseBranch, task.command?.preset, on);
  const res = await worktrees().create({
    repo: repoPath,
    branch,
    on,
    choice,
    name: formatBatchTabName(batch, task.key || task.title || task.id, 36),
    select,
    prepare: skillPlan ? async ({ path, on: wtOn }) => {
      warnSkills(await linkSkills(skillPlan, { target: "worktree", project: path, on: wtOn }));
    } : undefined,
    agent: { ...spec, tab: name },
  });
  // Core resolves create() while the setup tab is still running. The agent
  // gets its own tab later, sometimes in a replacement space.
  const pendingSetup = res.setup === "running";
  const job = pendingSetup && (shared("powermods-core.jobs") ?? [])
    .find(j => j.spaceId === res.spaceId && j.path === res.path);
  const createdPane = pendingSetup ? null : findPaneInSpace(res.spaceId);
  task.repoPath = repoPath;
  task.runtime = {
    ...task.runtime,
    createdByPilot: true,
    worktreePath: res.path,
    spaceId: res.spaceId,
    pendingSetup: pendingSetup ? { jobId: job?.id || "", tabName: name } : null,
    tabId: createdPane?.tab || "",
    terminalAddress: createdPane?.terminal || "",
    previousTabIds: [],
    branch,
    baseBranch: choice.remote ? `${choice.remote}/${choice.name}` : choice.name,
    startedAt: new Date().toISOString(),
    launchedAt: new Date().toISOString(),
    attempts: (task.runtime?.attempts ?? 0) + 1,
    lastError: "",
  };
  task.status = "running";
  return { mode: "new", spaceId: res.spaceId, worktreePath: res.path, branch };
}

function spaceTabIds(spaceId) {
  if (!spaceId) return [];
  const sp = (spaces() ?? []).find((s) => s.id === spaceId);
  return (sp?.tabs ?? []).map((tb) => tb.id).filter(Boolean);
}

function findPaneInSpace(spaceId, excludeTabIds = []) {
  if (!spaceId) return null;
  const excluded = new Set(excludeTabIds);
  const tabIds = new Set(spaceTabIds(spaceId).filter((id) => !excluded.has(id)));
  return (panes() ?? []).find((p) => p?.tab && tabIds.has(p.tab) && p.terminal) ?? null;
}

async function waitForNewPane(beforePanes, spaceId, { tries = 10, delayMs = 200, waitMs = null, excludeTabIds = [] } = {}) {
  const excluded = new Set(excludeTabIds);
  const maxTries = waitMs ? tries : 1;
  for (let i = 0; i < maxTries; i++) {
    const allowedTabs = new Set(spaceTabIds(spaceId).filter((id) => !excluded.has(id)));
    const p = (panes() ?? []).find((x) => x?.pane && !beforePanes.has(x.pane) && x.terminal && allowedTabs.has(x.tab));
    if (p) return p;
    if (waitMs && i + 1 < maxTries) await waitMs(delayMs);
  }
  return null;
}

/** Open a fallback provider tab inside the exact same worktree/space. */
export async function launchFallbackTab({ batch = null, task, profile, reason, previousProfile, waitMs = null, excludeTabIds = [] }) {
  const on = task.machine && task.machine !== "local" ? task.machine : null;
  const spaceId = task.runtime?.spaceId;
  const wtPath = task.runtime?.worktreePath;
  if (!spaceId || !(spaces() ?? []).some((s) => s.id === spaceId)) {
    throw new Error("Cannot open fallback tab: task space is no longer open.");
  }

  let gitStatus = "";
  let gitDiffStat = "";
  if (wtPath) {
    const st = await exec("git", ["status", "--short"], { cwd: wtPath, on }).catch(() => null);
    if (st?.code === 0) gitStatus = st.stdout || "";
    const df = await exec("git", ["diff", "--stat"], { cwd: wtPath, on }).catch(() => null);
    if (df?.code === 0) gitDiffStat = df.stdout || "";
  }

  const basePrompt = buildContinuationPrompt({ task, previousProfile, reason, gitStatus, gitDiffStat });
  const skillPlan = wtPath ? await inspectSkills({
    prompt: basePrompt, agent: profile?.provider, accountDir: profile?.accountDir || null,
    target: "worktree", project: wtPath, on, projected: false, choices: task.skillChoices,
  }) : null;
  warnSkills(await linkSkills(skillPlan, { target: "worktree", project: wtPath, on }));
  const prompt = appendWorkerInstructions(basePrompt, await readWorkspaceConfig());
  const spec = await buildLaunchSpec(profile, prompt, on, skillPlan);
  const fbRaw = `${task.key || task.title || task.id} · fb`;
  const name = batch ? formatBatchTabName(batch, fbRaw, 32) : `${tabLabel(null, task)} · fb`;
  const allExcluded = [...new Set([...(excludeTabIds ?? []), ...(task.runtime?.previousTabIds ?? []), ...spaceTabIds(spaceId), ...(task.runtime?.tabId ? [task.runtime.tabId] : [])])];
  const beforePanes = new Set((panes() ?? []).map((p) => p.pane));
  run("tab.new", { space: spaceId, name, ...spec, focus: false });
  const newPane = await waitForNewPane(beforePanes, spaceId, { waitMs, excludeTabIds: allExcluded });
  return { spaceId, name, profile, pane: newPane, previousTabIds: allExcluded };
}

/** Safely focus a live terminal, pane, or space without triggering error toasts. */
export function focusTarget({ address = null, paneId = null, spaceId = null } = {}) {
  const livePanes = panes() ?? [];
  if (address && livePanes.some((x) => x.terminal === address)) {
    run("pane.focus", { terminal: address });
    return true;
  }
  if (paneId && livePanes.some((x) => x.pane === paneId)) {
    run("pane.focus", { pane: paneId });
    return true;
  }
  if (spaceId && (spaces() ?? []).some((s) => s.id === spaceId)) {
    run("space.select", { id: spaceId });
    return true;
  }
  return false;
}

export { isWin };
