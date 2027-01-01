// Optional Orchestrator Agent launcher for a Pilot Batch. It keeps the session, to open it again later.
// Launches an interactive Orchestrator tab with a guardrail brief citing `bridge-client.mjs`.

import { run, notify, exec, spaces, panes, agents, terminals, shared, appHome, knownAgents, readTextFile, writeTextFile } from "herdr";
import { randomUUID } from "crypto";
import { buildAgentLaunch } from "./agent-accounts.js";
import { globalAgentArgs, mergeAgentArgs } from "./core.js";
import { batchPath, pilotDataDir, makeFolder, saveBatch, loadBatch } from "./store.js";
import { formatBatchTabName } from "./model.js";
import { resolveAgentRunArgv, resolveProviderStartupArgs, buildOrchestratorBrief, resumeArgs, canPresetSession, findOrchestratorTerminal, capturedSession } from "./orchestrator-model.js";
import { parseFallbackChain } from "./fallback-model.js";
import { focusTarget } from "./launch.js";
import { buildRepoCatalog } from "./machines.js";
import { orchestratorSkills } from "./skill-launch.js";
import { maybeSkillsService } from "./skills-client.js";
import { resolveCurrentWorkspace, readWorkspaceConfig } from "./workspace.js";

const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");

function providerGlobalArgs(key) {
  const k = String(key ?? "").trim().toLowerCase();
  const direct = globalAgentArgs(k);
  if (direct?.length) return direct;
  if (k === "agy") return globalAgentArgs("antigravity") ?? [];
  if (k === "antigravity") return globalAgentArgs("agy") ?? [];
  return [];
}

export function orchestratorStatus(batch) {
  const o = batch?.orchestrator;
  if (!o) return { running: false, status: "stopped", address: null, spaceId: null };
  const addr = o.terminalAddress;
  const ag = addr ? (agents() ?? []).find((a) => a.address === addr) : null;
  const p = addr ? (panes() ?? []).find((x) => x.terminal === addr) : null;
  const t = addr ? (terminals() ?? []).find((x) => x.address === addr) : null;
  if (ag || p || t) {
    return {
      running: true,
      status: ag?.status ?? p?.status ?? t?.status ?? "idle",
      address: addr,
      spaceId: ag?.space ?? o.spaceId ?? null,
    };
  }
  return { running: false, status: "stopped", address: null, spaceId: o.spaceId ?? null };
}

/** Clone or fast-forward pull the configured Orchestrator workspace repo inside the home cache. */
async function ensureOrchestratorRepo(slug, dir) {
  const head = await exec("git", ["-C", dir, "rev-parse", "--git-dir"], { timeout: 15000 }).catch(() => ({ code: -1 }));
  if (head.code !== 0) {
    const useGh = (await exec("gh", ["auth", "status"], { timeout: 15000 }).catch(() => ({ code: -1 }))).code === 0;
    const r = useGh
      ? await exec("gh", ["repo", "clone", slug, dir], { timeout: 180000 }).catch((e) => ({ code: -1, stdout: "", stderr: String(e?.message ?? e) }))
      : await exec("git", ["clone", "--", `git@github.com:${slug}.git`, dir], { timeout: 180000 }).catch((e) => ({ code: -1, stdout: "", stderr: String(e?.message ?? e) }));
    if (r.code !== 0) {
      const msg = `${r.stderr ?? ""}\n${r.stdout ?? ""}`.trim().split(/\r?\n/).filter((l) => l.trim()).slice(-4).join("\n");
      throw new Error(msg || "Clone failed.");
    }
    return;
  }
  const st = await exec("git", ["-C", dir, "status", "--porcelain"], { timeout: 15000 }).catch(() => ({ code: -1, stdout: "" }));
  if (st.code === 0 && !String(st.stdout ?? "").trim()) {
    await exec("git", ["-C", dir, "pull", "--ff-only"], { timeout: 30000 }).catch(() => null);
  }
}

/**
 * Where the instruction files of the workspace come from: { folder, hasRemote, prefix }. The default folder is
 * Pilot's own data, so a repository around it (dotfiles) does not count. The URL stays out: it can hold a token.
 */
async function instructionSource(ws) {
  const git = async (...args) => {
    const r = await exec("git", ["-C", ws.folder, ...args], { timeout: 15000 }).catch(() => null);
    return r?.code === 0 ? String(r.stdout ?? "").trim() : "";
  };
  if (ws.mode === "default" || !(await git("remote", "get-url", "origin"))) return { folder: ws.folder, hasRemote: false, prefix: "" };
  return { folder: ws.folder, hasRemote: true, prefix: await git("rev-parse", "--show-prefix") };
}

/** Sync `skills.yaml` inside the Orchestrator workspace via Skill Bundles when available. */
async function syncWorkspaceSkills(dir) {
  const svc = maybeSkillsService();
  if (!svc || typeof svc.syncManifest !== "function") return;
  const res = await svc.syncManifest({ project: dir }).catch((e) => ({ ok: false, reason: "error", errors: [String(e?.message ?? e)] }));
  if (res && !res.ok && !res.skipped && res.reason !== "not_git" && res.reason !== "no_manifest") {
    notify({
      title: "Orchestrator skills sync warning",
      body: (res.errors ?? []).join("; ") || "Could not sync skills.yaml in Orchestrator workspace.",
      level: "warning",
      timeout: 6000,
    });
  }
}

export async function launchOrchestrator({ batch, cx }) {
  if (!batch?.id) throw new Error("Missing batch.");
  const st = orchestratorStatus(batch);
  if (st.running) {
    focusTarget({ address: st.address, spaceId: st.spaceId });
    return { mode: "focused", status: st };
  }

  const ws = resolveCurrentWorkspace();
  if (ws.mode === "invalid_repo") throw new Error(ws.error);
  if (ws.mode === "repo") await ensureOrchestratorRepo(ws.repoSlug, ws.folder);
  if (ws.mode === "repo" || ws.mode === "local") await syncWorkspaceSkills(ws.folder);
  const folder = ws.folder;
  const wsCfg = await readWorkspaceConfig(folder);

  const dir = `${pilotDataDir()}/orchestrator`;
  await makeFolder(dir);
  const briefPath = `${dir}/${batch.id}-brief.md`;
  const bridgeClientPath = `${slash(appHome())}/mods/pilot/bridge-client.mjs`;
  const allowedProviders = String(shared("pilot.allowedProviders") || "claude, codex")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const fallbackChain = parseFallbackChain(shared("pilot.fallbackChain"));

  batch.decisions = Array.isArray(batch.decisions) ? batch.decisions : [];
  batch.learnings = Array.isArray(batch.learnings) ? batch.learnings : [];
  for (const key of ["autoMergePr", "selfImprovement"]) {
    if (batch[key] === undefined) batch[key] = shared(`pilot.${key}`) === true;
  }

  const autoApprove = shared("pilot.autoApprovePermissions") !== false;
  const key = String(shared("pilot.orchestratorProvider") || shared("pilot.defaultProvider") || "claude").trim().toLowerCase();
  const allProviders = [...new Set([
    ...allowedProviders,
    key,
    ...(batch.tasks ?? []).map((t) => t.agent?.provider).filter(Boolean),
    ...fallbackChain.map((f) => f?.provider).filter(Boolean),
  ].map((p) => String(p).trim().toLowerCase()).filter(Boolean))];
  const agentFlagsByProvider = {};
  for (const p of allProviders) {
    agentFlagsByProvider[p] = resolveProviderStartupArgs(p, providerGlobalArgs(p), { autoApprove });
  }

  const folderOf = (id) => (spaces() ?? []).find((s) => s.id === id)?.folder;
  const skills = await orchestratorSkills(batch, buildRepoCatalog(), folderOf);
  if (skills.errors.length) notify({ title: "Skills link warning", body: skills.errors.join("; "), level: "warning", timeout: 6000 });

  const brief = buildOrchestratorBrief({
    skillFlags: skills.flags,
    batch,
    batchFilePath: batchPath(batch.id),
    bridgeClientPath,
    fallbackChain,
    allowedProviders,
    agentFlagsByProvider,
    autoApprovePermissions: autoApprove,
    playbook: wsCfg.orchestratorPlaybook,
    playbookPath: wsCfg.orchestratorPlaybookPath,
    extraInstructions: wsCfg.orchestratorInstructions,
    workerPlaybook: wsCfg.workerPlaybook,
    workerPlaybookPath: wsCfg.workerPlaybookPath,
    workerInstructions: wsCfg.workerInstructions,
    instructions: await instructionSource(ws),
  });
  const before = await readTextFile(briefPath).catch(() => null);
  await writeTextFile(briefPath, brief, before);

  const model = String(shared("pilot.orchestratorModel") ?? "").trim();
  const installed = await knownAgents().catch(() => []);
  const { matchedKey, argv: baseArgv } = resolveAgentRunArgv(installed, key);
  const startupFlags = resolveProviderStartupArgs(matchedKey, providerGlobalArgs(matchedKey), { autoApprove });
  let extra = mergeAgentArgs(startupFlags, model ? ["--model", model] : []);
  const sessionId = canPresetSession(matchedKey, extra) ? randomUUID() : "";
  if (sessionId) extra = [...extra, "--session-id", sessionId];
  const prompt = `Read and execute the Pilot Orchestrator brief at "${briefPath}". Operate in Autonomous Mode: do NOT call AskUserQuestion or forward worker questions/approvals to the user for routine steps (local commits, submodules, feature branch pushes/PRs, shared-worktree handoffs, partial/OOM test caveats), except where the brief tells you to ask. Monitor workers with hc ls/hc read, consult task and repository context, answer workers directly with hc send/hc keys to keep them working, record every autonomous decision in batch.decisions in the Batch JSON, log corrections and obstacles in batch.learnings, and include all decisions taken in your final report.`;
  // The prompt quotes the brief path: on Windows the launch keeps those quotes.
  const spec = await buildAgentLaunch({ key: matchedKey, run: baseArgv }, extra, prompt, null, null, "");

  const beforeSpaces = new Set((spaces() ?? []).map((s) => s.id));
  const beforePanes = new Set((panes() ?? []).map((p) => p.pane));
  run("space.new", {
    name: formatBatchTabName(batch, batch.title || "Pilot", 32),
    folder,
    machine: "",
    tab: formatBatchTabName(batch, "orchestrator", 32),
    focus: true,
    ...spec,
  });

  const { spaceId: createdSpaceId, pane: createdPane } = await waitForTerminal(cx, {
    findSpace: () => (spaces() ?? []).find((s) => !beforeSpaces.has(s.id)) ?? null,
    beforePanes,
  });

  batch.executionMode = "orchestrator";
  batch.isStaging = false;
  batch.status = "running";
  batch.startedAt = batch.startedAt || new Date().toISOString();
  batch.orchestrator = {
    spaceId: createdSpaceId,
    tabId: createdPane?.tab ?? null,
    terminalAddress: createdPane?.terminal ?? null,
    provider: matchedKey,
    model,
    sessionId,
    folder,
    briefPath,
    startedAt: new Date().toISOString(),
  };
  await saveBatch(batch);
  return { mode: "launched", briefPath, orchestrator: batch.orchestrator };
}

/** Waits for the space and its new terminal pane. A pane of another space never counts. */
async function waitForTerminal(cx, { findSpace, beforePanes }) {
  let space = null;
  let pane = null;
  for (let i = 0; i < 50 && !pane; i++) {
    await new Promise((r) => cx.timer.after(200, r));
    space = findSpace();
    const tabs = new Set((space?.tabs ?? []).map((t) => t.id));
    pane = (panes() ?? []).find((p) => p.terminal && !beforePanes.has(p.pane) && tabs.has(p.tab)) ?? null;
  }
  return { spaceId: space?.id ?? null, pane };
}

/** Changes `batch.orchestrator` on disk. The status of the batch and of its tasks stays as it is. */
async function patchOrchestrator(batchId, patch) {
  const fresh = await loadBatch(batchId);
  if (!fresh?.orchestrator) return;
  fresh.orchestrator = { ...fresh.orchestrator, ...patch };
  await saveBatch(fresh, { touch: false });
}

/** Shows the Orchestrator agent of a started batch: its live terminal, or its session opened again. */
export async function reopenOrchestrator({ batchId, cx }) {
  const batch = await loadBatch(batchId);
  const saved = batch?.orchestrator;
  if (!saved) throw new Error("This batch has no Orchestrator.");
  const captured = capturedSession(terminals() ?? [], saved);
  if (captured) await patchOrchestrator(batchId, captured);
  const o = { ...saved, ...captured };

  const live = findOrchestratorTerminal(terminals() ?? [], o);
  if (live) {
    if (!focusTarget({ address: live.address, spaceId: o.spaceId })) {
      throw new Error(`The Orchestrator runs in terminal ${live.address}, which no pane shows.`);
    }
    return { mode: "focused" };
  }

  if (!o.sessionId) {
    throw new Error(`Pilot has no session id for this Orchestrator. Search Session Hub for ${batch.id}.`);
  }
  const installed = await knownAgents().catch(() => []);
  const { matchedKey, argv: baseArgv } = resolveAgentRunArgv(installed, o.provider || "claude");
  const resume = resumeArgs(matchedKey, o.sessionId);
  if (!resume) throw new Error(`Pilot cannot resume a session of ${matchedKey}.`);
  const flags = resolveProviderStartupArgs(matchedKey, providerGlobalArgs(matchedKey), {
    autoApprove: shared("pilot.autoApprovePermissions") !== false,
  });
  const extra = [...(o.model ? ["--model", o.model] : []), ...resume];
  const spec = await buildAgentLaunch({ key: matchedKey, run: baseArgv }, extra, null, null, null, "", flags);

  // Claude looks for a session in the folder where it started.
  const folder = o.folder || pilotDataDir();
  const name = formatBatchTabName(batch, "orchestrator", 32);
  const open = (spaces() ?? []).find((s) => s.id === o.spaceId) ?? null;
  const beforeSpaces = new Set((spaces() ?? []).map((s) => s.id));
  const beforePanes = new Set((panes() ?? []).map((p) => p.pane));
  if (open) {
    run("tab.new", { space: open.id, folder, name, ...spec });
    run("space.select", { id: open.id });
  } else {
    run("space.new", { name: formatBatchTabName(batch, batch.title || "Pilot", 32), folder, machine: "", tab: name, focus: true, ...spec });
  }
  const { spaceId, pane } = await waitForTerminal(cx, {
    findSpace: () => (spaces() ?? []).find((s) => (open ? s.id === open.id : !beforeSpaces.has(s.id))) ?? null,
    beforePanes,
  });
  if (pane) await patchOrchestrator(batchId, { spaceId, tabId: pane.tab, terminalAddress: pane.terminal });
  return { mode: "resumed" };
}
