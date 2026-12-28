// On-demand AI Strategy runner (`Fast (Metadata)` default and `Deep (Code)` optional).
// Runs detached in the background via `herdr-core` (`hc run --bg --no-parent`) so closing
// the Sprint Pilot dialog never cancels generation; monitors progress and posts completion
// notifications with sound and toast action.

import {
  exec, hc, shared, setShared, home, appHome, readTextFile, writeTextFile,
  notify, playSound, window as appWindow,
} from "herdr";
import { makeFolder } from "./store.js";
import {
  buildStrategyPayload,
  buildStrategyPrompt,
  extractJsonProposal,
  validateAndMergeProposal,
  extractLiveActivityLine,
  summarizeProposal,
} from "./strategy-model.js";

export const KEY_STRATEGY_RUN = "sprint-pilot.strategyRun";

const MOD = "sprint-pilot";
const POLL_LOCK = (globalThis.__sprintPilotStrategyPoll ??= { inFlight: false, lastPollAt: 0 });
const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const isWindows = () => { try { return appWindow().platform === "windows"; } catch { return false; } };
const psq = (s) => `'${String(s).replace(/['\u2018-\u201B]/g, "$&$&")}'`;
const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

const HEADLESS = {
  claude: ["claude", "-p", "{prompt}", "--permission-mode", "acceptEdits"],
  codex: ["codex", "exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "{prompt}"],
  agy: ["agy", "-p", "{prompt}", "--mode", "accept-edits"],
  antigravity: ["agy", "-p", "{prompt}", "--mode", "accept-edits"],
  opencode: ["opencode", "run", "--auto", "{prompt}"],
};

function resolveAgentKey(overrideKey = null) {
  const raw = String(overrideKey || shared("sprint-pilot.strategyAgent") || shared("sprint-pilot.defaultAgent") || "claude").trim().toLowerCase();
  if (raw === "antigravity") return "agy";
  return HEADLESS[raw] ? raw : "claude";
}

function buildHeadlessCmd(agentKey, mode, repoPaths, model = "") {
  const base = [...HEADLESS[agentKey]];
  const cleanModel = String(model ?? "").trim();
  if (cleanModel) {
    base.push("--model", cleanModel);
  }
  if (mode === "deep" && (agentKey === "claude" || agentKey === "codex")) {
    for (const rp of repoPaths.slice(0, 6)) {
      base.push("--add-dir", rp);
    }
  }
  return base;
}

function shortRepoName(r) {
  if (r?.name) return String(r.name);
  const rem = String(r?.repoRemote || r?.localPath || "").replace(/\\/g, "/");
  return rem.split("/").filter(Boolean).pop() || "";
}

async function writeFileSafe(path, text) {
  const before = await readTextFile(path).catch(() => null);
  await writeTextFile(path, text, before);
}

async function removeDirs(dirs) {
  const unique = [...new Set((dirs ?? []).filter(Boolean))];
  if (!unique.length) return;
  try {
    if (isWindows()) {
      const list = unique.map(psq).join(", ");
      await exec("pwsh", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `foreach ($p in @(${list})) { if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force } }`,
      ]).catch(() => {});
    } else {
      await exec("rm", ["-rf", ...unique]).catch(() => {});
    }
  } catch { /* ignore cleanup errors so a valid proposal is never discarded */ }
}

/** Return the active or last persisted AI Strategy background run metadata, or `null`. */
export function getStrategyRun() {
  const v = shared(KEY_STRATEGY_RUN);
  return v && typeof v === "object" && !Array.isArray(v) ? v : null;
}

function setStrategyRun(next) {
  setShared(KEY_STRATEGY_RUN, next ?? null);
  return next ?? null;
}

function safePlaySound(kind) {
  try { playSound(kind); } catch { /* ignore */ }
}

function notifyStrategyDone({ ok, mode, summary = "", error = "", statusAlive = false }) {
  const modeLabel = mode === "deep" ? "Deep" : "Fast";
  const action = statusAlive
    ? { name: `${MOD}.focus-strategy` }
    : { name: "mod.open", args: { name: MOD } };
  if (ok) {
    safePlaySound("done");
    notify({
      title: `AI Strategy ready (${modeLabel})`,
      body: `${summary || "Proposal ready"} · Click to review & apply.`,
      level: "success",
      timeout: 10000,
      action,
    });
  } else {
    safePlaySound("blocked");
    notify({
      title: `AI Strategy failed (${modeLabel})`,
      body: String(error || "Agent did not return a valid proposal.").slice(0, 220),
      level: "error",
      timeout: 10000,
      action,
    });
  }
}

/**
 * Start a detached background AI Strategy run via `hc run --bg --no-parent`.
 * Writes metadata to `shared("sprint-pilot.strategyRun")` and returns the run object.
 */
export async function startBackgroundStrategy({
  plan,
  workItems = [],
  evidenceMap = new Map(),
  repoCatalog = [],
  machines = [],
  mode = "fast",
  agentKey = null,
  model = null,
}) {
  const existing = getStrategyRun();
  if (existing?.status === "running") {
    throw new Error("An AI Strategy refinement is already running in the background.");
  }

  const resolvedMode = mode === "deep" ? "deep" : "fast";
  const resolvedAgent = resolveAgentKey(agentKey);
  const resolvedModel = String(model ?? shared("sprint-pilot.strategyModel") ?? "").trim();
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const metaDir = `${slash(appHome())}/data/${MOD}/strategy/${runId}`;
  const workDir = isWindows()
    ? `${slash(home())}/AppData/Local/Temp/herdr-sprint-pilot/strategy-${runId}`
    : metaDir;

  await makeFolder(metaDir);

  const repoPaths = resolvedMode === "deep"
    ? [...new Set((repoCatalog ?? []).map((r) => r?.localPath).filter(Boolean))].slice(0, 6)
    : [];
  const repoNames = resolvedMode === "deep"
    ? [...new Set((repoCatalog ?? []).filter((r) => r?.localPath).map(shortRepoName).filter(Boolean))].slice(0, 6)
    : [];
  const payload = buildStrategyPayload({ plan, workItems, evidenceMap, repoCatalog, machines, mode: resolvedMode });

  const metaContextFile = `${metaDir}/context.json`;
  const metaPromptFile = `${metaDir}/prompt.md`;
  const snapshotFile = `${metaDir}/plan-snapshot.json`;
  const resultFile = `${metaDir}/result.json`;
  const contextFile = isWindows() ? `${workDir}/context.json` : metaContextFile;
  const promptFile = isWindows() ? `${workDir}/prompt.md` : metaPromptFile;
  const outputFile = `${workDir}/proposal.json`;
  const stdoutFile = `${workDir}/output.txt`;

  await writeFileSafe(metaContextFile, JSON.stringify(payload, null, 2) + "\n");
  await writeFileSafe(metaPromptFile, buildStrategyPrompt({ mode: resolvedMode, contextFile, outputFile, repoPaths }));
  await writeFileSafe(snapshotFile, JSON.stringify({ plan, machines, repoCatalog }, null, 2) + "\n");

  const words = buildHeadlessCmd(resolvedAgent, resolvedMode, repoPaths, resolvedModel);
  let prog;
  let argv;
  if (isWindows()) {
    const line = words.map((w) => (w === "{prompt}" ? "$prompt" : psq(w))).join(" ");
    const script = [
      "$ErrorActionPreference = 'Continue'",
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
      `New-Item -ItemType Directory -Force -Path ${psq(workDir)} | Out-Null`,
      `Copy-Item -LiteralPath ${psq(metaContextFile)} -Destination ${psq(contextFile)} -Force`,
      `Copy-Item -LiteralPath ${psq(metaPromptFile)} -Destination ${psq(promptFile)} -Force`,
      `$prompt = Get-Content -Raw -Encoding UTF8 -LiteralPath ${psq(promptFile)}`,
      `Set-Location -LiteralPath ${psq(workDir)}`,
      "$global:LASTEXITCODE = 0",
      `& { & ${line} } *> ${psq(stdoutFile)}`,
      "if ($LASTEXITCODE) { exit $LASTEXITCODE }",
      "if (-not $?) { exit 1 }",
      "exit 0",
      "",
    ].join("\n");
    const psPath = `${metaDir}/run.ps1`;
    await writeFileSafe(psPath, `\uFEFF${script}`);
    prog = "pwsh";
    argv = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", psPath];
  } else {
    const line = words.map((w) => (w === "{prompt}" ? '"$prompt"' : shq(w))).join(" ");
    const shPath = `${metaDir}/run.sh`;
    await writeFileSafe(
      shPath,
      `cd ${shq(workDir)} || exit 1\nprompt=$(cat ${shq(promptFile)})\n${line} > ${shq(stdoutFile)} 2>&1\nexit $?\n`,
    );
    prog = "sh";
    argv = [shPath];
  }

  // Intentionally omit `herdr.space` label so this background terminal stays hidden from Herdr spaces/tabs.
  const r = await hc([
    "run", "--bg", "--json", "--no-parent",
    "--label", `sprint-pilot-strategy=${runId}`,
    "--cwd", metaDir,
    "--", prog, ...argv,
  ]);
  if (r.code !== 0) {
    await removeDirs([workDir, metaDir]);
    throw new Error((r.stderr || r.stdout || "Could not launch background AI strategy process.").trim());
  }

  let address = null;
  try { address = JSON.parse(r.stdout)?.address ?? null; } catch { address = null; }
  if (!address) address = /\b((?:[\w-]+\/)?t[0-9a-z]+)\b/.exec(r.stdout)?.[1] ?? null;
  if (!address) {
    await removeDirs([workDir, metaDir]);
    throw new Error(`hc run did not return a terminal address: ${String(r.stdout ?? "").trim()}`);
  }

  const run = {
    runId,
    planId: plan?.planId || "default",
    mode: resolvedMode,
    agentKey: resolvedAgent,
    model: resolvedModel,
    itemCount: payload.items?.length ?? 0,
    repoCount: repoPaths.length,
    repoNames,
    address,
    metaDir,
    workDir,
    outputFile,
    stdoutFile,
    snapshotFile,
    resultFile,
    status: "running",
    startedAt: Date.now(),
    endedAt: null,
    timeoutMs: resolvedMode === "deep" ? 480000 : 180000,
    hasOutputFile: false,
    hasStdout: false,
    lastLine: "",
    summary: "",
    error: "",
    notified: false,
  };
  return setStrategyRun(run);
}

/** Read the persisted validated proposal JSON for a ready background strategy run. */
export async function loadStrategyResult(run = getStrategyRun()) {
  if (!run?.resultFile) return null;
  const raw = await readTextFile(run.resultFile).catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Cancel a running background strategy job, kill its hc terminal, remove temp folders, and clear shared state. */
export async function cancelStrategyRun(run = getStrategyRun()) {
  const target = run || getStrategyRun();
  if (target?.address) {
    await hc(["kill", target.address]).catch(() => null);
    await hc(["rm", target.address]).catch(() => null);
  }
  if (target) {
    await removeDirs([target.workDir, target.metaDir]);
  }
  setStrategyRun(null);
}

/** Clear shared state and clean up temp folders for a finished or running strategy job. */
export async function discardStrategyRun(run = getStrategyRun()) {
  const target = run || getStrategyRun();
  if (target?.status === "running") {
    await cancelStrategyRun(target);
    return;
  }
  setStrategyRun(null);
  if (target) {
    await removeDirs([target.workDir, target.metaDir]);
  }
}

/**
 * Poll the background AI Strategy job (safe to call from both the status bar chip and dialog).
 * Updates `shared("sprint-pilot.strategyRun")` only when status/activity actually changes.
 */
export async function pollStrategyRun({ statusAlive = false, force = false } = {}) {
  const now = Date.now();
  if (POLL_LOCK.inFlight) return getStrategyRun();
  if (!force && now - POLL_LOCK.lastPollAt < 1500) return getStrategyRun();

  const run = getStrategyRun();
  if (!run || run.status !== "running") return run;

  POLL_LOCK.inFlight = true;
  POLL_LOCK.lastPollAt = now;
  try {
    // Enforce timeout.
    const timeoutMs = Number(run.timeoutMs) || 300000;
    if (now - (Number(run.startedAt) || now) > timeoutMs) {
      if (run.address) {
        await hc(["kill", run.address]).catch(() => null);
        await hc(["rm", run.address]).catch(() => null);
      }
      await removeDirs([run.workDir]);
      const secs = Math.round(timeoutMs / 1000);
      const error = `AI strategy (${run.agentKey}) timed out after ${secs}s.`;
      const next = setStrategyRun({ ...run, status: "failed", endedAt: Date.now(), error, notified: true });
      notifyStrategyDone({ ok: false, mode: run.mode, error, statusAlive });
      return next;
    }

    const res = run.address ? await hc(["get", run.address, "--json"]).catch(() => null) : null;
    let info = null;
    if (res?.code === 0) {
      try {
        const j = JSON.parse(res.stdout);
        info = j?.terminal ?? j;
      } catch {
        info = null;
      }
    }

    if (info && info.state !== "finished") {
      const [outFileText, stdoutText] = await Promise.all([
        run.outputFile ? readTextFile(run.outputFile).catch(() => "") : Promise.resolve(""),
        run.stdoutFile ? readTextFile(run.stdoutFile).catch(() => "") : Promise.resolve(""),
      ]);
      const hasOutputFile = Boolean(String(outFileText || "").trim());
      const hasStdout = Boolean(String(stdoutText || "").trim());
      const lastLine = extractLiveActivityLine(stdoutText);
      if (
        hasOutputFile !== Boolean(run.hasOutputFile)
        || hasStdout !== Boolean(run.hasStdout)
        || lastLine !== String(run.lastLine || "")
      ) {
        const latest = getStrategyRun();
        if (latest?.runId === run.runId && latest.status === "running") {
          return setStrategyRun({ ...latest, hasOutputFile, hasStdout, lastLine });
        }
      }
      return getStrategyRun();
    }

    // Finished (or terminal vanished): collect output and validate proposal.
    if (run.address) await hc(["rm", run.address]).catch(() => null);

    const [fileText, outText, snapRaw] = await Promise.all([
      run.outputFile ? readTextFile(run.outputFile).catch(() => "") : Promise.resolve(""),
      run.stdoutFile ? readTextFile(run.stdoutFile).catch(() => "") : Promise.resolve(""),
      run.snapshotFile ? readTextFile(run.snapshotFile).catch(() => "") : Promise.resolve(""),
    ]);

    let snap = null;
    try { snap = snapRaw ? JSON.parse(snapRaw) : null; } catch { snap = null; }

    // Guard against cancellation while we were reading files.
    const stillCurrent = getStrategyRun();
    if (!stillCurrent || stillCurrent.runId !== run.runId) return stillCurrent;

    const proposal = extractJsonProposal(fileText) ?? extractJsonProposal(outText);
    const cleanupDirs = run.workDir && run.workDir !== run.metaDir ? [run.workDir] : [];

    if (!proposal) {
      await removeDirs(cleanupDirs);
      const errSnippet = String(outText || "").trim().slice(0, 260);
      const error = errSnippet
        ? `AI agent (${run.agentKey}) did not produce valid proposal JSON: ${errSnippet}`
        : `AI agent (${run.agentKey}) did not produce valid proposal JSON (exit ${info?.exit_code ?? "?"}).`;
      const next = setStrategyRun({ ...run, status: "failed", endedAt: Date.now(), error, notified: true });
      notifyStrategyDone({ ok: false, mode: run.mode, error, statusAlive });
      return next;
    }

    if (!snap?.plan) {
      await removeDirs(cleanupDirs);
      const error = "Missing plan snapshot for AI strategy validation.";
      const next = setStrategyRun({ ...run, status: "failed", endedAt: Date.now(), error, notified: true });
      notifyStrategyDone({ ok: false, mode: run.mode, error, statusAlive });
      return next;
    }

    const merged = validateAndMergeProposal(snap.plan, proposal, {
      mode: run.mode,
      machines: snap.machines ?? [],
      repoCatalog: snap.repoCatalog ?? [],
    });
    if (!merged.ok) {
      await removeDirs(cleanupDirs);
      const error = merged.error || "Invalid AI strategy proposal.";
      const next = setStrategyRun({ ...run, status: "failed", endedAt: Date.now(), error, notified: true });
      notifyStrategyDone({ ok: false, mode: run.mode, error, statusAlive });
      return next;
    }

    const result = { ...merged, agentKey: run.agentKey, mode: run.mode, model: run.model };
    await writeFileSafe(run.resultFile, JSON.stringify(result, null, 2) + "\n");
    await removeDirs(cleanupDirs);

    const summary = summarizeProposal(result);
    const next = setStrategyRun({
      ...run,
      status: "ready",
      endedAt: Date.now(),
      hasOutputFile: true,
      summary,
      error: "",
      notified: true,
    });
    notifyStrategyDone({ ok: true, mode: run.mode, summary, statusAlive });
    return next;
  } catch (e) {
    const latest = getStrategyRun();
    if (latest?.runId === run.runId && latest.status === "running") {
      const error = String(e?.message ?? e);
      const next = setStrategyRun({ ...latest, status: "failed", endedAt: Date.now(), error, notified: true });
      notifyStrategyDone({ ok: false, mode: run.mode, error, statusAlive });
      return next;
    }
    return latest;
  } finally {
    POLL_LOCK.inFlight = false;
  }
}

/** Realistic running Deep AI Strategy state for visual preview (`sprint-pilot.strategy-running-demo`). */
export function demoStrategyRunningState() {
  return {
    runId: "demo-running",
    planId: "sprint-proj",
    mode: "deep",
    agentKey: "claude",
    model: "sonnet",
    itemCount: 8,
    repoCount: 3,
    repoNames: ["billing-api", "pos-client", "web-app"],
    status: "running",
    startedAt: Date.now() - 84000,
    endedAt: null,
    timeoutMs: 480000,
    hasOutputFile: false,
    hasStdout: true,
    lastLine: "Checking file overlap between PROJ-102 (idempotency header) and PROJ-104 (API contract) in billing-api/src/…",
    summary: "",
    error: "",
    notified: false,
  };
}

/**
 * Validate configured providers and models via `validate-models.mjs`.
 * Returns `{ ok, text, error }`.
 */
export async function validateConfiguredModels() {
  const payload = JSON.stringify({
    "sprint-pilot.strategyAgent": shared("sprint-pilot.strategyAgent") ?? null,
    "sprint-pilot.strategyModel": shared("sprint-pilot.strategyModel") ?? null,
    "sprint-pilot.orchestratorAgent": shared("sprint-pilot.orchestratorAgent") ?? null,
    "sprint-pilot.orchestratorModel": shared("sprint-pilot.orchestratorModel") ?? null,
    "sprint-pilot.defaultAgent": shared("sprint-pilot.defaultAgent") ?? null,
    "sprint-pilot.executionModel": shared("sprint-pilot.executionModel") ?? null,
  });
  const script = `${slash(appHome())}/mods/sprint-pilot/validate-models.mjs`;
  try {
    const r = await exec("node", ["--no-warnings", script, "test", payload], { timeout: 60000 });
    const line = String(r?.stdout ?? "").trim().split(/\r?\n/).pop() || "";
    let answer = null;
    try { answer = JSON.parse(line); } catch { /* fall through */ }
    if (answer?.text && !answer.error) {
      return { ok: true, text: String(answer.text), error: "" };
    }
    return {
      ok: false,
      text: "",
      error: String(answer?.error ?? (String(r?.stderr ?? "").trim().split(/\r?\n/).pop() || `Validator exited with code ${r?.code ?? "?"}.`)),
    };
  } catch (e) {
    return { ok: false, text: "", error: `Could not run validator (requires Node.js): ${e?.message ?? e}` };
  }
}

/** Sample AI strategy proposal for visual preview (`herdr-app do sprint-pilot.strategy-demo`). */
export function demoStrategyProposal(plan) {
  if (!plan?.waves?.length) return null;
  const copy = JSON.parse(JSON.stringify(plan));
  const rationale = {};
  const waves = copy.waves.map((w, wi) => ({
    name: wi === 0 ? "Wave 1 — Reopened & Critical Path" : `Wave ${wi + 1} — Follow-ups & Refactors`,
    tracks: w.tracks.map((tr, ti) => {
      const note = wi === 0 && ti === 0
        ? "Reopened billing fix isolated in its own worktree; blocks QA sign-off."
        : wi === 0 && tr.repoRemote?.includes("web-app")
          ? "Independent UI repo — safe to run in parallel with billing-api."
          : "Queued sequentially after Wave 1 to avoid shared billing module conflicts.";
      rationale[tr.id] = note;
      return {
        id: tr.id,
        name: tr.name,
        repoRemote: tr.repoRemote,
        branch: tr.branch,
        baseBranch: tr.baseBranch || "main",
        rationale: note,
        steps: tr.steps.map((s) => ({ workItemId: s.workItemId, mode: s.mode })),
      };
    }),
  }));

  // Demonstrate moving an unpinned item from Wave 2 into Wave 1 if available.
  if (waves.length >= 2 && waves[1].tracks.length >= 2) {
    const moved = waves[1].tracks.pop();
    moved.rationale = "Promoted by AI: independent CSV export module has zero file overlap with billing refund fix.";
    rationale[moved.id] = moved.rationale;
    waves[0].tracks.push(moved);
  }

  const raw = {
    waves,
    rationale,
    warnings: [
      "PROJ-102 and PROJ-104 both touch checkout documentation/contracts — kept PROJ-104 in Wave 2.",
    ],
  };
  return {
    ...validateAndMergeProposal(plan, raw, { mode: "fast" }),
    agentKey: "claude",
    mode: "fast",
  };
}
