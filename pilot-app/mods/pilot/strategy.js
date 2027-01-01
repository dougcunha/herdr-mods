// Detached background AI Strategy runner via `hc run --bg --no-parent`.
// On Windows, runs headless agents inside `%TEMP%` so Codex workspace-write sandboxes can write proposal.json.

import {
  hc, shared, setShared, home, appHome, readTextFile, writeTextFile,
  notify, playSound, window as appWindow,
} from "herdr";
import { makeFolder } from "./store.js";
import { buildRepoCatalog } from "./machines.js";
import { readWorkspaceConfig } from "./workspace.js";
import { KEY_PILOT_STRATEGY_RUN } from "./model.js";
import {
  buildStrategyPayload, buildStrategyPrompt, extractJsonProposal, validateProposal,
} from "./strategy-model.js";

const MOD = "pilot";
const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const isWindows = () => { try { return appWindow().platform === "windows"; } catch { return false; } };
const psq = (s) => `'${String(s).replace(/['\u2018-\u201B]/g, "$&$&")}'`;
const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

const HEADLESS = {
  claude: ["claude", "-p", "{prompt}", "--permission-mode", "acceptEdits"],
  codex: ["codex", "exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "{prompt}"],
  agy: ["agy", "-p", "{prompt}", "--mode", "accept-edits"],
  opencode: ["opencode", "run", "--auto", "{prompt}"],
};

function resolveProvider(raw) {
  const v = String(raw || shared("pilot.strategyProvider") || shared("pilot.defaultProvider") || "claude").trim().toLowerCase();
  if (v === "antigravity") return "agy";
  return HEADLESS[v] ? v : "claude";
}

function allowedProvidersList() {
  const raw = String(shared("pilot.allowedProviders") || "claude, codex");
  const list = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.length ? list : [resolveProvider()];
}

export function getStrategyRun() {
  const v = shared(KEY_PILOT_STRATEGY_RUN);
  return v && typeof v === "object" && !Array.isArray(v) ? v : null;
}

export function discardStrategyRun() {
  setShared(KEY_PILOT_STRATEGY_RUN, null);
}

async function writeSafe(filePath, content) {
  const before = await readTextFile(filePath).catch(() => null);
  await writeTextFile(filePath, content, before);
}

/** Start a detached AI Strategy run (`Fast` or `Deep`) for a Draft batch. */
export async function startStrategyRun({ batch, repoCatalog = [], machines = [], mode = "fast" }) {
  const existing = getStrategyRun();
  if (existing?.status === "running") {
    throw new Error("An AI Strategy job is already running.");
  }
  const resolvedMode = mode === "deep" ? "deep" : "fast";
  const provider = resolveProvider();
  const model = String(shared("pilot.strategyModel") ?? "").trim();
  const allowedProviders = allowedProvidersList();
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const metaDir = `${slash(appHome())}/data/${MOD}/strategy/${runId}`;
  const workDir = isWindows()
    ? `${slash(home())}/AppData/Local/Temp/herdr-pilot/strategy-${runId}`
    : metaDir;

  await makeFolder(metaDir);
  const repoPaths = resolvedMode === "deep"
    ? [...new Set((repoCatalog ?? []).map((r) => r.localPath).filter(Boolean))].slice(0, 6)
    : [];

  const wsCfg = await readWorkspaceConfig();
  const payload = buildStrategyPayload({
    batch,
    repoCatalog,
    machines,
    allowedProviders,
    mode: resolvedMode,
    ...wsCfg.commandTemplates,
  });
  const metaContextFile = `${metaDir}/context.json`;
  const metaPromptFile = `${metaDir}/prompt.md`;
  const contextFile = isWindows() ? `${workDir}/context.json` : metaContextFile;
  const promptFile = isWindows() ? `${workDir}/prompt.md` : metaPromptFile;
  const outputFile = `${workDir}/proposal.json`;
  const stdoutFile = `${workDir}/output.txt`;

  await writeSafe(metaContextFile, JSON.stringify(payload, null, 2) + "\n");
  await writeSafe(metaPromptFile, buildStrategyPrompt({
    mode: resolvedMode,
    contextFile,
    outputFile,
    repoPaths,
    ...wsCfg.commandTemplates,
    strategyInstructions: wsCfg.strategyInstructions,
  }));

  const words = [...HEADLESS[provider]];
  if (model) words.push("--model", model);
  if (resolvedMode === "deep" && (provider === "claude" || provider === "codex")) {
    for (const rp of repoPaths) words.push("--add-dir", rp);
  }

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
      `& { & ${line} } *> ${psq(stdoutFile)}`,
      "exit $LASTEXITCODE",
      "",
    ].join("\n");
    const psPath = `${metaDir}/run.ps1`;
    await writeSafe(psPath, `\uFEFF${script}`);
    prog = "pwsh";
    argv = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", psPath];
  } else {
    const line = words.map((w) => (w === "{prompt}" ? '"$prompt"' : shq(w))).join(" ");
    const shPath = `${metaDir}/run.sh`;
    await writeSafe(shPath, `cd ${shq(workDir)} || exit 1\nprompt=$(cat ${shq(promptFile)})\n${line} > ${shq(stdoutFile)} 2>&1\nexit $?\n`);
    prog = "sh";
    argv = [shPath];
  }

  const r = await hc(["run", "--bg", "--json", "--no-parent", "--label", `pilot-strategy=${runId}`, "--cwd", metaDir, "--", prog, ...argv]);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "Could not start AI Strategy job.").trim());
  let address = null;
  try { address = JSON.parse(r.stdout)?.address ?? null; } catch { address = /\b((?:[\w-]+\/)?t[0-9a-z]+)\b/.exec(r.stdout)?.[1] ?? null; }

  const run = {
    runId, batchId: batch.id, mode: resolvedMode, provider, model, allowedProviders,
    address, metaDir, workDir, outputFile, stdoutFile,
    status: "running", startedAt: Date.now(), endedAt: null,
    summary: "", error: "", proposal: null,
  };
  setShared(KEY_PILOT_STRATEGY_RUN, run);
  return run;
}

function extractLastLine(text) {
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").trim())
    .filter(Boolean);
  return lines.length ? lines[lines.length - 1].slice(0, 120) : "";
}

async function isTerminalExited(address) {
  if (!address) return false;
  const r = await hc(["get", address, "--json"]).catch(() => null);
  if (!r) return false;
  if (r.code !== 0) return true;
  try {
    const info = JSON.parse(r.stdout || "{}");
    const state = String(info?.state ?? info?.status ?? "").toLowerCase();
    return Boolean(info?.exited || info?.exit_code != null || state === "exited" || state === "dead" || state === "stopped");
  } catch {
    return false;
  }
}

export async function pollStrategyRun(batchLookup) {
  const run = getStrategyRun();
  if (!run || run.status !== "running") return run;

  const rawOut = await readTextFile(run.outputFile).catch(() => null);
  const rawStdout = await readTextFile(run.stdoutFile).catch(() => null);
  const lastLine = rawStdout ? extractLastLine(rawStdout) : (run.lastLine || "");
  const timeoutMs = run.mode === "deep" ? 480000 : 180000;
  const timedOut = Date.now() - run.startedAt > timeoutMs;

  const finishFromProposal = async (proposalText) => {
    const proposal = extractJsonProposal(proposalText);
    const batch = typeof batchLookup === "function" ? await batchLookup(run.batchId) : null;
    if (!proposal || !batch) return null;
    const checked = validateProposal(batch, proposal, { allowedProviders: run.allowedProviders, repoCatalog: buildRepoCatalog() });
    const hasChanges = checked.ok && (checked.changes.length > 0 || Boolean(checked.batchCode) || Boolean(checked.batchTitle));
    const summary = checked.ok
      ? (hasChanges ? checked.summary : "No changes proposed (current task settings look good).")
      : "";
    const next = {
      ...run,
      status: checked.ok ? "ready" : "error",
      endedAt: Date.now(),
      lastLine,
      summary,
      batchCode: checked.ok ? (checked.batchCode || "") : "",
      batchTitle: checked.ok ? (checked.batchTitle || "") : "",
      error: checked.ok ? "" : checked.error,
      changes: checked.ok ? checked.changes : [],
      warnings: checked.warnings ?? [],
    };
    setShared(KEY_PILOT_STRATEGY_RUN, next);
    try { playSound(checked.ok ? "done" : "blocked"); } catch { /* ignore */ }
    notify({
      title: checked.ok ? `AI Strategy ready (${run.mode})` : "AI Strategy invalid proposal",
      body: checked.ok ? `${summary} · Open Pilot to preview & apply.` : checked.error,
      level: checked.ok ? "success" : "error",
      timeout: 8000,
    });
    return next;
  };

  if (rawOut) {
    const done = await finishFromProposal(rawOut);
    if (done) return done;
  }

  const exited = await isTerminalExited(run.address);
  if (exited) {
    if (rawStdout) {
      const doneFromStdout = await finishFromProposal(rawStdout);
      if (doneFromStdout) return doneFromStdout;
    }
    const reason = lastLine || "Agent exited without writing a proposal JSON file.";
    const next = { ...run, status: "error", endedAt: Date.now(), lastLine, error: reason };
    setShared(KEY_PILOT_STRATEGY_RUN, next);
    try { playSound("blocked"); } catch { /* ignore */ }
    notify({ title: `AI Strategy failed (${run.mode})`, body: reason.slice(0, 220), level: "error", timeout: 8000 });
    return next;
  }

  if (timedOut) {
    if (run.address) await hc(["kill", run.address]).catch(() => {});
    const next = { ...run, status: "error", endedAt: Date.now(), lastLine, error: "AI Strategy timed out." };
    setShared(KEY_PILOT_STRATEGY_RUN, next);
    try { playSound("blocked"); } catch { /* ignore */ }
    notify({ title: `AI Strategy timed out (${run.mode})`, body: lastLine || "Try again or check provider CLI.", level: "error", timeout: 8000 });
    return next;
  }

  if (lastLine && lastLine !== run.lastLine) {
    const updated = { ...run, lastLine };
    setShared(KEY_PILOT_STRATEGY_RUN, updated);
    return updated;
  }
  return run;
}

export async function cancelStrategyRun() {
  const run = getStrategyRun();
  if (run?.address) await hc(["kill", run.address]).catch(() => {});
  setShared(KEY_PILOT_STRATEGY_RUN, null);
}
