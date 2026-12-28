// Direct Step and Wave launching through PowerMods Core (`worktrees().create()`).
// Never calls `git worktree add` directly.

import { run, spaces, panes, knownAgents, shared } from "herdr";
import { worktrees, agentStart, globalAgentArgs, mergeAgentArgs } from "./core.js";
import { buildStepPrompt } from "./planner.js";
import { resolveAgentRunArgv } from "./orchestrator-model.js";
import { savePlan, saveBinding } from "./store.js";

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** Build the explicit `choice` required by PowerMods Core API v2+. */
export async function resolveChoice(repo, branch, mode, on = null) {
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
  let base = null;
  if (mode === "sdd-hotfix") {
    const prod = branches.filter((b) => b.remote === "origin" && /^production/i.test(b.name));
    if (prod.length === 1) base = prod[0];
  }
  if (!base) base = branches.find((b) => b.highlight) ?? branches.find((b) => b.ref === "HEAD") ?? branches[0];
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

/** Resolve agent argv + launch task using PowerMods global flags, configured executionModel, and `agentStart()`. */
export async function buildAgentSpec(step, workItem, agentKeyOverride = null, track = null, on = null) {
  const key = agentKeyOverride || shared("sprint-pilot.defaultAgent") || "claude";
  const model = String(shared("sprint-pilot.executionModel") ?? "").trim();
  const all = await knownAgents({ on }).catch(() => []);
  const { matchedKey, argv: baseArgv } = resolveAgentRunArgv(all, key);
  const extra = mergeAgentArgs(globalAgentArgs(matchedKey) ?? [], model ? ["--model", model] : []);
  const argv = [...baseArgv, ...extra];
  const prompt = buildStepPrompt(step, workItem, track);
  return agentStart(argv, prompt);
}

/** Match a Track's `repoRemote` against discovered local repositories. */
export function findLocalRepo(track, repoCatalog = []) {
  const want = String(track?.repoRemote ?? "").trim().toLowerCase();
  if (!want || want === "unassigned") return null;
  return repoCatalog.find((r) => String(r?.repoRemote ?? "").toLowerCase() === want)
    ?? repoCatalog.find((r) => String(r?.name ?? "").toLowerCase() === want.split("/").pop())
    ?? null;
}

/** Resolve the checkout path for a Track on a given machine (`null` = local). */
export function findRepoOnMachine(track, repoCatalog = [], machineId = null) {
  const repo = findLocalRepo(track, repoCatalog);
  if (!repo) return null;
  if (!machineId || machineId === "local") return repo.localPath || null;
  return repo.machinePaths?.[machineId] || null;
}

/** Launch one Step: reuses Track's live space if bound, otherwise creates a worktree via PowerMods Core. */
export async function launchStep({ plan, binding, track, step, workItem, repoCatalog = [], select = true }) {
  if (!workItem) throw new Error("Missing work item for step.");
  const on = track?.machine && track.machine !== "local" ? track.machine : null;
  const liveSpaces = new Map((spaces() ?? []).map((s) => [s.id, s]));
  const boundTrack = binding.tracks?.[track.id];
  const agentSpec = await buildAgentSpec(step, workItem, null, track, on);
  const tabName = workItem.jira?.key
    || (workItem.kind === "slack" ? `slack-${String(workItem.slack?.channelName || "msg").replace(/^#/, "").slice(0, 16)}` : String(workItem.title || step.id).slice(0, 20));

  if (boundTrack?.spaceId && liveSpaces.has(boundTrack.spaceId) && (boundTrack.machine ?? null) === on) {
    run("tab.new", { space: boundTrack.spaceId, name: tabName, ...agentSpec, focus: select });
    step.status = "running";
    step.attempts = (step.attempts ?? 0) + 1;
    track.status = "in_progress";
    plan.updatedAt = new Date().toISOString();
    await savePlan(plan);
    return { mode: "tab", spaceId: boundTrack.spaceId, path: boundTrack.worktreePath, on };
  }

  const repoPath = findRepoOnMachine(track, repoCatalog, on);
  if (!repoPath) {
    throw new Error(
      on
        ? `Repository "${track.repoRemote}" was not found on machine "${on}". Open it there or pick another machine.`
        : `Repository "${track.repoRemote}" was not found locally. Open it once or add it in Repo Launcher.`,
    );
  }

  const choice = await resolveChoice(repoPath, track.branch, step.mode, on);
  const r = await worktrees().create({
    repo: repoPath,
    branch: track.branch,
    on,
    choice,
    name: track.name,
    select,
    agent: { ...agentSpec, tab: tabName },
  });

  binding.tracks = {
    ...(binding.tracks ?? {}),
    [track.id]: {
      machine: on,
      localRepoPath: repoPath,
      worktreePath: r.path,
      spaceId: r.spaceId,
      lastSeenAt: new Date().toISOString(),
    },
  };
  step.status = "running";
  step.attempts = (step.attempts ?? 0) + 1;
  track.status = "in_progress";
  plan.updatedAt = new Date().toISOString();
  await Promise.all([saveBinding(binding), savePlan(plan)]);
  return { mode: "worktree", spaceId: r.spaceId, path: r.path, setup: r.setup, on };
}

/** Launch the first incomplete Step of every pending Track in a Wave. */
export async function launchWave({ plan, binding, wave, repoCatalog = [] }) {
  const started = [];
  const errors = [];
  let first = true;
  for (const track of wave?.tracks ?? []) {
    const step = (track.steps ?? []).find((s) => s.status !== "done" && s.status !== "running");
    if (!step) continue;
    const workItem = plan.workItems?.[step.workItemId];
    try {
      const res = await launchStep({ plan, binding, track, step, workItem, repoCatalog, select: first });
      started.push({ trackId: track.id, stepId: step.id, ...res });
      first = false;
    } catch (e) {
      errors.push({ trackId: track.id, stepId: step.id, error: String(e?.message ?? e) });
    }
  }
  return { started, errors };
}

/** Safely focus a live pane or space without triggering an error toast for vanished IDs. */
export function focusTarget({ address = null, paneId = null, spaceId = null } = {}) {
  const livePanes = panes() ?? [];
  if (address) {
    const p = livePanes.find((x) => x.terminal === address);
    if (p) { run("pane.focus", { terminal: address }); return true; }
  }
  if (paneId) {
    const p = livePanes.find((x) => x.pane === paneId);
    if (p) { run("pane.focus", { pane: paneId }); return true; }
  }
  if (spaceId && (spaces() ?? []).some((s) => s.id === spaceId)) {
    run("space.select", { id: spaceId });
    return true;
  }
  return false;
}

/** Helper used by UI to resolve a Track's live space id by binding or matching worktree path. */
export function trackSpaceId(track, binding) {
  const liveSpaces = spaces() ?? [];
  const bound = binding?.tracks?.[track?.id];
  if (bound?.spaceId && liveSpaces.some((s) => s.id === bound.spaceId)) return bound.spaceId;
  if (bound?.worktreePath) {
    const target = norm(bound.worktreePath);
    const tabToSpace = new Map();
    for (const sp of liveSpaces) {
      for (const tab of sp?.tabs ?? []) {
        if (tab?.id) tabToSpace.set(tab.id, sp.id);
      }
    }
    const hit = (panes() ?? []).find((p) => norm(p.cwd) === target);
    if (hit?.tab && tabToSpace.has(hit.tab)) return tabToSpace.get(hit.tab);
  }
  return null;
}
