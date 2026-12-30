// Runtime report generator: collects git commit/PR metadata and launches detached AI summary.

import { exec, hc, shared, setShared, home, appHome, readTextFile, writeTextFile, window as appWindow } from "herdr";
import { KEY_PILOT_REPORT_RUN } from "./model.js";
import { makeFolder } from "./store.js";
import { buildStructuredReport, buildReportSummaryPrompt } from "./report-model.js";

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

function resolveProvider() {
  const v = String(shared("pilot.reportProvider") || shared("pilot.defaultProvider") || "claude").trim().toLowerCase();
  if (v === "antigravity") return "agy";
  return HEADLESS[v] ? v : "claude";
}

async function writeSafe(filePath, content) {
  const before = await readTextFile(filePath).catch(() => null);
  await writeTextFile(filePath, content, before);
}

/** Collect commit count and PR URL for a single task (best-effort, non-fatal). */
export async function collectTaskGitMeta(task) {
  const cwd = task.runtime?.worktreePath || task.repoPath;
  const on = task.machine && task.machine !== "local" ? task.machine : undefined;
  const branch = task.runtime?.branch || task.worktree?.branch || "";
  const base = task.runtime?.baseBranch || "origin/main";
  if (!cwd) return;

  if (branch) {
    const rev = await exec("git", ["rev-list", "--count", `${base}..${branch}`], { cwd, on }).catch(() => null);
    if (rev?.code === 0) {
      const n = Number(rev.stdout.trim());
      if (Number.isFinite(n)) task.runtime.commitsCount = n;
    }
    const pr = await exec("gh", ["pr", "list", "--head", branch, "--state", "all", "--limit", "1", "--json", "url,state"], { cwd, on }).catch(() => null);
    if (pr?.code === 0 && pr.stdout) {
      try {
        const list = JSON.parse(pr.stdout);
        if (Array.isArray(list) && list[0]?.url) task.runtime.prUrl = list[0].url;
      } catch { /* ignore invalid gh output */ }
    }
  }
}

export async function generateBatchReport(batch) {
  for (const task of batch.tasks ?? []) {
    await collectTaskGitMeta(task);
  }
  const prevSummary = batch.report?.aiSummary || "";
  const prevStatus = batch.report?.aiSummaryStatus || "pending";
  batch.report = buildStructuredReport(batch);
  if (prevSummary) {
    batch.report.aiSummary = prevSummary;
    batch.report.aiSummaryStatus = prevStatus;
  }
  return batch.report;
}

export async function startAiSummaryRun(batch) {
  if (!batch?.report) batch.report = buildStructuredReport(batch);
  const provider = resolveProvider();
  const model = String(shared("pilot.reportModel") ?? "").trim();
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const metaDir = `${slash(appHome())}/data/${MOD}/reports/${runId}`;
  const workDir = isWindows() ? `${slash(home())}/AppData/Local/Temp/herdr-pilot/report-${runId}` : metaDir;
  await makeFolder(metaDir);

  const metaPrompt = `${metaDir}/prompt.md`;
  const promptFile = isWindows() ? `${workDir}/prompt.md` : metaPrompt;
  const outputFile = `${workDir}/summary.md`;
  await writeSafe(metaPrompt, buildReportSummaryPrompt(batch.report, outputFile));

  const words = [...HEADLESS[provider]];
  if (model) words.push("--model", model);

  let prog;
  let argv;
  if (isWindows()) {
    const line = words.map((w) => (w === "{prompt}" ? "$prompt" : psq(w))).join(" ");
    const script = [
      "$ErrorActionPreference = 'Continue'",
      `New-Item -ItemType Directory -Force -Path ${psq(workDir)} | Out-Null`,
      `Copy-Item -LiteralPath ${psq(metaPrompt)} -Destination ${psq(promptFile)} -Force`,
      `$prompt = Get-Content -Raw -Encoding UTF8 -LiteralPath ${psq(promptFile)}`,
      `Set-Location -LiteralPath ${psq(workDir)}`,
      `& { & ${line} } *> ${psq(`${workDir}/output.txt`)}`,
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
    await writeSafe(shPath, `cd ${shq(workDir)} || exit 1\nprompt=$(cat ${shq(promptFile)})\n${line} > ${shq(`${workDir}/output.txt`)} 2>&1\nexit $?\n`);
    prog = "sh";
    argv = [shPath];
  }

  const r = await hc(["run", "--bg", "--json", "--no-parent", "--label", `pilot-report=${runId}`, "--cwd", metaDir, "--", prog, ...argv]);
  if (r.code !== 0) {
    batch.report.aiSummaryStatus = "error";
    return null;
  }
  batch.report.aiSummaryStatus = "running";
  const meta = { runId, batchId: batch.id, outputFile, startedAt: Date.now(), status: "running" };
  setShared(KEY_PILOT_REPORT_RUN, meta);
  return meta;
}

export async function pollAiSummaryRun(batchLookup, saveBatchFn) {
  const run = shared(KEY_PILOT_REPORT_RUN);
  if (!run || run.status !== "running") return run;
  const text = await readTextFile(run.outputFile).catch(() => null);
  if (text && text.trim()) {
    const batch = await batchLookup(run.batchId);
    if (batch) {
      batch.report = batch.report || buildStructuredReport(batch);
      batch.report.aiSummary = text.trim();
      batch.report.aiSummaryStatus = "done";
      await saveBatchFn(batch);
    }
    setShared(KEY_PILOT_REPORT_RUN, { ...run, status: "done", endedAt: Date.now() });
    return { ...run, status: "done" };
  }
  if (Date.now() - run.startedAt > 180000) {
    setShared(KEY_PILOT_REPORT_RUN, { ...run, status: "error", endedAt: Date.now() });
    return { ...run, status: "error" };
  }
  return run;
}
