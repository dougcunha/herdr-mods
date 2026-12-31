// Optional Orchestrator Agent launcher for a Pilot Batch.
// Launches an interactive Orchestrator tab with a guardrail brief citing `bridge-client.mjs`.

import { run, notify, spaces, panes, agents, terminals, shared, appHome, knownAgents, readTextFile, writeTextFile } from "herdr";
import { buildAgentLaunch } from "./agent-accounts.js";
import { globalAgentArgs, mergeAgentArgs } from "./core.js";
import { batchPath, pilotDataDir, makeFolder, saveBatch } from "./store.js";
import { formatBatchTabName } from "./model.js";
import { resolveAgentRunArgv, resolveProviderStartupArgs, buildOrchestratorBrief } from "./orchestrator-model.js";
import { parseFallbackChain } from "./fallback-model.js";
import { focusTarget } from "./launch.js";
import { buildRepoCatalog } from "./machines.js";
import { orchestratorSkills } from "./skill-launch.js";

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

export async function launchOrchestrator({ batch, cx }) {
  if (!batch?.id) throw new Error("Missing batch.");
  const st = orchestratorStatus(batch);
  if (st.running) {
    focusTarget({ address: st.address, spaceId: st.spaceId });
    return { mode: "focused", status: st };
  }

  const dir = `${pilotDataDir()}/orchestrator`;
  await makeFolder(dir);
  const briefPath = `${dir}/${batch.id}-brief.md`;
  const bridgeClientPath = `${slash(appHome())}/mods/pilot/bridge-client.mjs`;
  const allowedProviders = String(shared("pilot.allowedProviders") || "claude, codex")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const fallbackChain = parseFallbackChain(shared("pilot.fallbackChain"));

  batch.decisions = Array.isArray(batch.decisions) ? batch.decisions : [];
  if (batch.autoMergePr === undefined) {
    batch.autoMergePr = shared("pilot.autoMergePr") === true;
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
  });
  const before = await readTextFile(briefPath).catch(() => null);
  await writeTextFile(briefPath, brief, before);

  const model = String(shared("pilot.orchestratorModel") ?? "").trim();
  const installed = await knownAgents().catch(() => []);
  const { matchedKey, argv: baseArgv } = resolveAgentRunArgv(installed, key);
  const startupFlags = resolveProviderStartupArgs(matchedKey, providerGlobalArgs(matchedKey), { autoApprove });
  const extra = mergeAgentArgs(startupFlags, model ? ["--model", model] : []);
  const prompt = `Read and execute the Pilot Orchestrator brief at "${briefPath}". Operate in Autonomous Mode: do NOT call AskUserQuestion or forward worker questions/approvals to the user for routine steps (local commits, submodules, feature branch pushes/PRs, shared-worktree handoffs, partial/OOM test caveats). Monitor workers with hc ls/hc read, consult task and repository context, answer workers directly with hc send/hc keys to keep them working, record every autonomous decision in batch.decisions in the Batch JSON, and include all decisions taken in your final report.`;
  // The prompt quotes the brief path: on Windows the launch keeps those quotes.
  const spec = await buildAgentLaunch({ key: matchedKey, run: baseArgv }, extra, prompt, null, null, "");

  const beforeSpaces = new Set((spaces() ?? []).map((s) => s.id));
  const beforePanes = new Set((panes() ?? []).map((p) => p.pane));
  run("space.new", {
    name: formatBatchTabName(batch, batch.title || "Pilot", 32),
    folder: pilotDataDir(),
    machine: "",
    tab: formatBatchTabName(batch, "orchestrator", 32),
    focus: true,
    ...spec,
  });

  let createdSpace = null;
  let createdPane = null;
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => cx.timer.after(200, r));
    if (!createdSpace) createdSpace = (spaces() ?? []).find((s) => !beforeSpaces.has(s.id)) ?? null;
    if (!createdPane) createdPane = (panes() ?? []).find((p) => !beforePanes.has(p.pane)) ?? null;
    if (createdSpace && createdPane) break;
  }

  batch.executionMode = "orchestrator";
  batch.isStaging = false;
  batch.status = "running";
  batch.startedAt = batch.startedAt || new Date().toISOString();
  batch.orchestrator = {
    spaceId: createdSpace?.id ?? null,
    tabId: createdPane?.tab ?? null,
    terminalAddress: createdPane?.terminal ?? null,
    briefPath,
    startedAt: new Date().toISOString(),
  };
  await saveBatch(batch);
  return { mode: "launched", briefPath, orchestrator: batch.orchestrator };
}
