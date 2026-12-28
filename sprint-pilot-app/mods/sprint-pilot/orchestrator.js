// Orchestrator Agent launcher and live status tracker.
// Opens a dedicated Herdr space/tab running the configured agent with a guardrail brief file.

import { run, spaces, panes, terminals, agents, shared, appHome, knownAgents, readTextFile, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { agentStart, globalAgentArgs, mergeAgentArgs } from "./core.js";
import { planPath, bindingPath, plansDir, ensurePlansDir, saveBinding } from "./store.js";
import { focusTarget } from "./launch.js";
import { buildOrchestratorBrief, resolveAgentRunArgv } from "./orchestrator-model.js";
import { parseAllowedAgents } from "./machines-model.js";

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const safeId = (id) => String(id ?? "default").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "default";

const waitMs = (cx, ms) => (
  typeof cx?.sleep === "function"
    ? cx.sleep(ms)
    : new Promise((resolve) => cx.timer.after(ms, resolve))
);

function tabToSpaceMap() {
  const map = new Map();
  for (const sp of spaces() ?? []) {
    for (const tab of sp?.tabs ?? []) {
      if (tab?.id) map.set(tab.id, sp.id);
    }
  }
  return map;
}

/** Check whether the bound Orchestrator Agent terminal is still live. */
export function orchestratorStatus(binding) {
  const o = binding?.orchestrator;
  if (!o) return { running: false, status: "stopped", address: null, paneId: null, spaceId: null };
  const liveAgents = agents() ?? [];
  const livePanes = panes() ?? [];
  const liveTerms = terminals() ?? [];
  const liveSpaces = spaces() ?? [];
  const tabSpace = tabToSpaceMap();
  const ag = o.terminalAddress ? liveAgents.find((a) => a.address === o.terminalAddress) : null;
  const pane = o.terminalAddress ? livePanes.find((p) => p.terminal === o.terminalAddress) : null;
  const term = o.terminalAddress ? liveTerms.find((t) => t.address === o.terminalAddress) : null;
  const hasSpace = o.spaceId && liveSpaces.some((s) => s.id === o.spaceId);
  if (ag || pane || term) {
    const spaceId = ag?.space ?? (pane?.tab ? tabSpace.get(pane.tab) : null) ?? (hasSpace ? o.spaceId : null);
    return {
      running: true,
      status: ag?.status ?? pane?.status ?? term?.status ?? "idle",
      address: o.terminalAddress,
      paneId: ag?.pane ?? pane?.pane ?? null,
      spaceId,
    };
  }
  return { running: false, status: "stopped", address: null, paneId: null, spaceId: hasSpace ? o.spaceId : null };
}

async function resolveOrchestratorAgentSpec(prompt) {
  const key = String(shared("sprint-pilot.orchestratorAgent") || shared("sprint-pilot.defaultAgent") || "claude").trim();
  const model = String(shared("sprint-pilot.orchestratorModel") ?? "").trim();
  const all = await knownAgents().catch(() => []);
  const { matchedKey, argv: baseArgv } = resolveAgentRunArgv(all, key);
  const extra = mergeAgentArgs(globalAgentArgs(matchedKey) ?? [], model ? ["--model", model] : []);
  return agentStart([...baseArgv, ...extra], prompt);
}

/**
 * Launch the Orchestrator Agent in a dedicated Herdr space, or focus it if already running.
 */
export async function launchOrchestrator(cx, { plan, binding, repoCatalog = [], machines = [] }) {
  if (!plan?.planId) throw new Error("No active plan to orchestrate.");
  const st = orchestratorStatus(binding);
  if (st.running) {
    focusTarget({ address: st.address, paneId: st.paneId, spaceId: st.spaceId });
    return { mode: "focused", status: st };
  }

  await ensurePlansDir();
  const dir = `${norm(appHome())}/data/sprint-pilot/orchestrator`;
  await fs.mkdir(dir, { recursive: true }).catch(() => {});
  const briefPath = `${dir}/${safeId(plan.planId)}-brief.md`;
  const bridgeClientPath = `${norm(appHome())}/mods/sprint-pilot/bridge-client.mjs`;
  const defaultAgent = String(shared("sprint-pilot.defaultAgent") || "claude").trim();
  const executionConfig = {
    defaultAgent,
    executionModel: String(shared("sprint-pilot.executionModel") ?? "").trim(),
    allowedAgents: parseAllowedAgents(shared("sprint-pilot.executionAgents"), defaultAgent),
  };
  const brief = buildOrchestratorBrief({
    plan,
    checkpointPath: planPath(plan.planId),
    bindingPath: bindingPath(plan.planId),
    bridgeClientPath,
    repoCatalog,
    machines,
    executionConfig,
  });
  const beforeBrief = await readTextFile(briefPath).catch(() => null);
  await writeTextFile(briefPath, brief, beforeBrief);

  const prompt = `Read and execute the Sprint Pilot Orchestrator brief at "${briefPath}". Begin coordinating the earliest incomplete wave now, following all guardrails.`;
  const spec = await resolveOrchestratorAgentSpec(prompt);
  const beforeSpaces = new Set((spaces() ?? []).map((s) => s.id));
  const beforePanes = new Set((panes() ?? []).map((p) => p.pane));
  const spaceName = `Pilot: ${plan.project || "Orchestrator"}`.slice(0, 36);

  run("space.new", {
    name: spaceName,
    folder: plansDir(),
    machine: "",
    tab: "orchestrator",
    focus: true,
    ...spec,
  });

  let createdSpace = null;
  let createdPane = null;
  for (let i = 0; i < 16; i++) {
    await waitMs(cx, 250);
    if (!createdSpace) createdSpace = (spaces() ?? []).find((s) => !beforeSpaces.has(s.id)) ?? null;
    if (!createdPane) createdPane = (panes() ?? []).find((p) => !beforePanes.has(p.pane)) ?? null;
    if (createdSpace && createdPane) break;
  }

  const tabSpace = tabToSpaceMap();
  binding.orchestrator = {
    spaceId: createdSpace?.id ?? (createdPane?.tab ? tabSpace.get(createdPane.tab) : null) ?? null,
    tabId: createdPane?.tab ?? null,
    terminalAddress: createdPane?.terminal ?? null,
    briefPath,
    startedAt: new Date().toISOString(),
  };
  await saveBinding(binding);
  return { mode: "launched", briefPath, orchestrator: binding.orchestrator };
}
