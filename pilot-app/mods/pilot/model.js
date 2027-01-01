// Pure 2-level Pilot domain model: Batch -> Waves -> Tasks.
// Zero herdr/gpui imports: tested directly with `node --test`.

export const SCHEMA_VERSION = 1;
export const KEY_PILOT_INBOX = "pilot.inbox";
export const KEY_PILOT_ACTIVE_KEYS = "pilot.activeKeys";
export const KEY_PILOT_STATUS = "pilot.statusSummary";
export const KEY_PILOT_FOCUS = "pilot.openFocus";
export const KEY_PILOT_LEADER = "pilot.supervisorLeader";
export const KEY_PILOT_REV = "pilot.batchesRev";
export const KEY_PILOT_STRATEGY_RUN = "pilot.strategyRun";
export const KEY_PILOT_REPORT_RUN = "pilot.reportRun";

export const COMMAND_PRESETS = [
  { id: "sdd", label: "SDD flow", jiraOnly: true },
  { id: "hotfix", label: "SDD hotfix", jiraOnly: true },
  { id: "qa", label: "QA test", jiraOnly: true },
  { id: "work", label: "Work", jiraOnly: false },
  { id: "plan", label: "Plan", jiraOnly: false },
  { id: "investigate", label: "Investigate", jiraOnly: false },
  { id: "custom", label: "Custom", jiraOnly: false },
];

const QA_STATUS_RE = /ready\s*to\s*test|read\s*to\s*test|ok\s*p\/?\s*teste|in\s*test|para\s*teste|awaiting\s*qa|qa\s*ready/i;
const HOTFIX_TYPE_RE = /emergenc|hotfix|incident/i;

export function isQaStatus(status) {
  return QA_STATUS_RE.test(String(status ?? ""));
}

export function isHotfixIssueType(issueType) {
  return HOTFIX_TYPE_RE.test(String(issueType ?? ""));
}

export function inferTaskKind(item) {
  if (item?.kind === "qa" || item?.suggestedPreset === "qa") return "qa";
  if (isQaStatus(item?.status || item?.issueMeta?.status)) return "qa";
  return "impl";
}

export const TASK_TERMINAL_STATES = new Set(["done", "failed", "cancelled", "rate_limited"]);
export const TASK_LOCKED_STATES = new Set(["running", "blocked", "done", "failed", "cancelled", "rate_limited"]);
export const BATCH_ACTIVE_STATES = new Set(["draft", "running", "paused"]);

export function makeId(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function slug(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "task";
}

/** Normalize a git remote URL into canonical `host/owner/repo` lowercase form. */
export function normalizeRemote(raw) {
  const s = String(raw ?? "").trim().replace(/\\/g, "/");
  if (!s) return "";
  const ssh = /^git@([^:]+):(.+?)(?:\.git)?$/i.exec(s);
  if (ssh) return `${ssh[1].toLowerCase()}/${ssh[2].replace(/^\/+|\/+$/g, "").toLowerCase()}`;
  const http = /^https?:\/\/(?:[^@]+@)?([^/]+)\/(.+?)(?:\.git)?$/i.exec(s);
  if (http) return `${http[1].toLowerCase()}/${http[2].replace(/^\/+|\/+$/g, "").toLowerCase()}`;
  return s.replace(/\.git$/i, "").replace(/^\/+|\/+$/g, "").toLowerCase();
}

const PROD_BRANCH_RE = /^production(?:$|[-_/])/i;

/** Pick the base branch for a new worktree: `main`/`master` for features, `production*` only for hotfixes. */
export function pickBaseBranch(branches = [], { baseHint = "", preset = "work" } = {}) {
  const list = Array.isArray(branches) ? branches : [];
  if (!list.length) return null;
  const hint = String(baseHint ?? "").trim();
  if (hint) {
    const clean = hint.replace(/^refs\/remotes\//, "").replace(/^refs\/heads\//, "");
    const hit = list.find((b) => b.ref === hint)
      ?? list.find((b) => b.remote && `${b.remote}/${b.name}` === clean)
      ?? list.find((b) => b.remote === "origin" && b.name === clean)
      ?? list.find((b) => !b.remote && b.ref === `refs/heads/${clean}`)
      ?? list.find((b) => b.name === clean);
    if (hit) return hit;
  }
  if (preset === "hotfix") {
    const exactOriginProd = list.find((b) => b.remote === "origin" && b.name === "production");
    if (exactOriginProd) return exactOriginProd;
    const originProds = list.filter((b) => b.remote === "origin" && PROD_BRANCH_RE.test(b.name));
    if (originProds.length === 1) return originProds[0];
    const localProd = list.find((b) => !b.remote && b.name === "production");
    if (localProd) return localProd;
  }
  return list.find((b) => b.remote === "origin" && b.name === "main")
    ?? list.find((b) => b.remote === "origin" && b.name === "master")
    ?? list.find((b) => b.remote && b.name === "main")
    ?? list.find((b) => b.remote && b.name === "master")
    ?? list.find((b) => !b.remote && b.ref === "refs/heads/main")
    ?? list.find((b) => !b.remote && b.ref === "refs/heads/master")
    ?? list.find((b) => b.highlight && !PROD_BRANCH_RE.test(b.name))
    ?? list.find((b) => b.highlight)
    ?? list.find((b) => b.ref === "HEAD")
    ?? list[0];
}

export function suggestBranch(source, key, title, preset = "work") {
  const idPart = source === "jira" && key ? key : source === "github" && key ? `issue-${String(key).replace(/^#/, "")}` : slug(key || title);
  const titleSlug = slug(title).slice(0, 32);
  const suffix = titleSlug && titleSlug !== "task" ? `-${titleSlug}` : "";
  if (preset === "hotfix") return `hotfix/${idPart}${suffix}`;
  if (preset === "qa") return `agent/qa-${idPart}${suffix}`;
  if (preset === "plan") return `agent/plan-${idPart}${suffix}`;
  if (preset === "investigate") return `agent/investigate-${idPart}${suffix}`;
  return `agent/${idPart}${suffix}`;
}

function applyCommandTemplate(tpl, { key = "", title = "", url = "" } = {}) {
  return String(tpl ?? "")
    .replace(/\{key\}/g, key)
    .replace(/\{title\}/g, title)
    .replace(/\{url\}/g, url)
    .trim();
}

/** Render an initial command string from a preset and task metadata. */
export function renderPresetCommand(preset, item = {}, opts = {}) {
  const key = String(item.key ?? "").trim();
  const title = String(item.title ?? "").trim() || "task";
  const url = String(item.url ?? "").trim();
  const source = item.source || "manual";
  const tracker = source === "jira" ? "Jira" : source === "github" ? "GitHub" : "task";
  const ref = key ? `${tracker} ${key}: ${title}${url ? ` (${url})` : ""}` : title;

  if (preset === "sdd") {
    const tpl = String(opts?.sddCommandTemplate ?? "").trim();
    if (tpl) return applyCommandTemplate(tpl, { key, title, url });
    return `Implement ${ref} using a spec-driven workflow: inspect the codebase, write a concise plan/spec, implement focused changes, run relevant tests, and commit clearly.`;
  }
  if (preset === "hotfix") {
    const tpl = String(opts?.hotfixCommandTemplate ?? "").trim();
    if (tpl) return applyCommandTemplate(tpl, { key, title, url });
    return `Implement a targeted hotfix for ${ref} based on the production branch: find the root cause, apply the minimal safe fix, add a regression test, and commit clearly.`;
  }
  if (preset === "qa") {
    const tpl = String(opts?.qaCommandTemplate ?? "").trim();
    if (tpl) return applyCommandTemplate(tpl, { key, title, url });
    if (source === "jira" && key) {
      return `Run QA verification for Jira ${key}: ${title}${url ? ` (${url})` : ""}. Read the test script and acceptance criteria on the issue and execute all automatable tests.`;
    }
    return `Run QA verification for ${ref}. Execute all automatable tests and record evidence.`;
  }
  if (preset === "plan") {
    return `Plan the work on ${ref}. Read the code, write a concrete plan with files and verification steps, then wait for approval.`;
  }
  if (preset === "investigate") {
    return `Investigate ${ref}. Find the root cause with file:line evidence without modifying files or committing.`;
  }
  if (preset === "work") {
    return `Work on ${ref}. Make focused changes, run relevant tests, and commit clearly.`;
  }
  return item.commandText || `Work on ${ref}.`;
}

/** Append workspace WORKER.md playbook and extra worker instructions to a worker prompt. */
export function appendWorkerInstructions(prompt, { workerPlaybook = "", workerInstructions = "" } = {}) {
  const parts = [String(prompt ?? "").trimEnd()];
  const playbook = String(workerPlaybook ?? "").trim();
  const extra = String(workerInstructions ?? "").trim();
  if (playbook) {
    parts.push("", "## Worker Playbook", "", playbook);
  }
  if (extra) {
    parts.push("", "## Extra Worker Instructions", "", extra);
  }
  return parts.join("\n");
}

export function createWave({ id = makeId("w"), index = 1, title = null, pauseAfter = false } = {}) {
  return {
    id,
    index,
    title: title || `Wave ${index}`,
    pauseAfter: Boolean(pauseAfter),
    gateApproved: false,
  };
}

export function normalizeBatchCode(raw) {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9_-]+/g, "")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 12);
}

/** One line of at most 60 characters. A title that the person typed sets `titleLocked`: AI Strategy keeps it. */
export function normalizeBatchTitle(raw) {
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60).trimEnd();
}

export function deriveBatchCode(id) {
  const tail = String(id ?? "001").replace(/[^A-Za-z0-9]/g, "").slice(-3).toUpperCase() || "001";
  return `P-${tail}`;
}

export function batchCode(batch) {
  return normalizeBatchCode(batch?.code) || deriveBatchCode(batch?.id || "001");
}

export function nextBatchCode(existingBatches = []) {
  let max = 0;
  for (const b of existingBatches ?? []) {
    const m = /^P(\d+)$/i.exec(String(b?.code ?? "").trim());
    if (m) max = Math.max(max, Number(m[1]) || 0);
  }
  return `P${max + 1}`;
}

export function formatBatchTabName(batch, label, maxLen = 32) {
  const code = batchCode(batch);
  const prefix = `[${code}]`;
  const clean = String(label ?? "").trim() || "task";
  const full = clean.toUpperCase().startsWith(prefix.toUpperCase())
    ? clean
    : `${prefix} ${clean}`;
  return full.slice(0, Math.max(prefix.length, maxLen));
}

export function createBatch({ id = makeId("b"), code = "", title = null, isStaging = false, autoMergePr = false, selfImprovement = false, now = new Date().toISOString() } = {}) {
  const wave = createWave({ index: 1, title: "Wave 1" });
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    code: normalizeBatchCode(code) || deriveBatchCode(id),
    codeLocked: false,
    titleLocked: false,
    title: title || (isStaging ? "Staging" : `Batch ${id.slice(-4)}`),
    status: "draft",
    isStaging: Boolean(isStaging),
    archived: false,
    archivedAt: null,
    autoMergePr: Boolean(autoMergePr),
    selfImprovement: Boolean(selfImprovement),
    executionMode: "deterministic",
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: null,
    waves: [wave],
    tasks: [],
    orchestrator: null,
    decisions: [],
    learnings: [],
    report: null,
    cleanupHistory: [],
  };
}

/** The lists that only the Orchestrator agent writes, straight into the batch file. */
const AGENT_LISTS = ["decisions", "learnings"];

/** Keep the agent's lists of the file: the copy in memory can be older than the last write of the agent. */
export function keepAgentLists(batch, onDisk) {
  for (const key of AGENT_LISTS) {
    if (Array.isArray(onDisk?.[key])) batch[key] = onDisk[key];
  }
  return batch;
}

/** Copy configuration only. A retry never rewrites the source report. */
export function rerunDraft(source, code, only = null) {
  const draft = createBatch({ code, title: "Rerun " + batchCode(source), autoMergePr: source.autoMergePr, selfImprovement: source.selfImprovement });
  const tasks = only ? [only] : source.tasks;
  const ids = new Map(tasks.map(t => [t.id, makeId("t")]));
  const waves = source.waves.filter(w => !only || w.id === only.waveId);
  draft.waves = waves.map((w, i) => createWave({ index: i + 1, title: w.title, pauseAfter: !only && w.pauseAfter }));
  draft.tasks = tasks.map(t => {
    const copy = JSON.parse(JSON.stringify(t));
    copy.id = ids.get(t.id);
    copy.waveId = draft.waves[waves.findIndex(w => w.id === t.waveId)].id;
    copy.status = "pending";
    copy.runtime = emptyRuntime();
    const wt = copy.worktree;
    if (wt.mode === "share") {
      wt.shareWithTaskId = ids.get(wt.shareWithTaskId) || "";
      if (!wt.shareWithTaskId) wt.mode = "new";
    }
    if (wt.mode === "new" && wt.branch && t.runtime?.cleanup?.branchDeleted !== true) {
      wt.branch += "-" + draft.code.toLowerCase();
    }
    return copy;
  });
  return draft;
}

function normGithubRepo(raw) {
  return String(raw ?? "")
    .trim()
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, "")
    .replace(/^github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
}

export function createTaskFromItem(item = {}, { waveId = null, order = 0, defaults = {} } = {}) {
  const source = item.source === "jira" || item.source === "github" ? item.source : "manual";
  const key = String(item.key ?? "").trim();
  const title = String(item.title ?? "").trim() || key || "Untitled task";
  const dedupeKey = item.dedupeKey || (
    source === "jira" && key ? `jira:${String(item.site || "default").trim().toLowerCase()}:${key}`
      : source === "github" && key ? `gh:${normGithubRepo(item.repoRemote || item.repo || "")}:${key}`
        : ""
  );
  const kind = inferTaskKind(item);
  const rawPreset = item.suggestedPreset || (
    kind === "qa" && source === "jira" ? "qa"
      : source === "jira" && isHotfixIssueType(item.issueType) ? "hotfix"
        : defaults.preset || (source === "jira" ? "sdd" : "work")
  );
  const preset = (rawPreset === "sdd" || rawPreset === "hotfix" || rawPreset === "qa") && source !== "jira" ? "work" : rawPreset;
  const cmdText = item.suggestedCommand || renderPresetCommand(
    preset,
    { source, key, title, url: item.url },
    {
      sddCommandTemplate: defaults.sddCommandTemplate || "",
      hotfixCommandTemplate: defaults.hotfixCommandTemplate || "",
      qaCommandTemplate: defaults.qaCommandTemplate || "",
    },
  );

  return {
    id: makeId("t"),
    waveId,
    order,
    source,
    kind,
    key,
    dedupeKey,
    title,
    url: String(item.url ?? "").trim(),
    issueMeta: {
      site: String(item.site ?? "").trim(),
      issueType: String(item.issueType ?? "").trim(),
      status: String(item.status ?? "").trim(),
      priority: String(item.priority ?? "").trim(),
      components: Array.isArray(item.components) ? [...item.components] : [],
      labels: Array.isArray(item.labels) ? [...item.labels] : [],
      description: String(item.description ?? "").slice(0, 6000),
      extraFields: String(item.extraFields ?? "").slice(0, 4000),
    },
    repoRemote: normalizeRemote(item.repoRemote || ""),
    repoPath: String(item.repoPath ?? "").trim().replace(/\\/g, "/"),
    machine: String(item.machine || "local").trim() || "local",
    worktree: {
      mode: item.worktreeMode === "existing" || item.worktreeMode === "share" ? item.worktreeMode : "new",
      branch: item.branch || suggestBranch(source, key, title, preset),
      baseBranch: String(item.baseBranch ?? "").trim(),
      existingSpaceId: String(item.existingSpaceId ?? "").trim(),
      existingPath: String(item.existingPath ?? "").trim().replace(/\\/g, "/"),
      shareWithTaskId: String(item.shareWithTaskId ?? "").trim(),
    },
    agent: {
      provider: String(item.provider || defaults.provider || "claude").trim().toLowerCase(),
      model: String(item.model ?? defaults.model ?? "").trim(),
      effort: String(item.effort ?? defaults.effort ?? "").trim(),
      accountDir: String(item.accountDir ?? "").trim(),
      fallbackOverride: Array.isArray(item.fallbackOverride) ? item.fallbackOverride : null,
    },
    command: {
      preset,
      text: cmdText,
      customized: Boolean(item.suggestedCommand),
    },
    lockedFields: Array.isArray(item.lockedFields) ? [...new Set(item.lockedFields)] : [],
    status: "pending",
    runtime: emptyRuntime(),
  };
}

export function emptyRuntime() {
  return {
    createdByPilot: false,
    worktreePath: "",
    spaceId: "",
    tabId: "",
    terminalAddress: "",
    branch: "",
    baseBranch: "",
    startedAt: null,
    endedAt: null,
    attempts: 0,
    fallbackIndex: 0,
    fallbackEvents: [],
    lastError: "",
    rateLimitMatched: "",
    prUrl: "",
    commitsCount: 0,
    cleanup: { state: "pending", reason: "", at: null, method: "", branchDeleted: false },
  };
}

export function ensureWave(batch, waveIndex = 1) {
  let wave = (batch.waves ?? []).find((w) => w.index === waveIndex);
  if (!wave) {
    wave = createWave({ index: waveIndex });
    batch.waves = [...(batch.waves ?? []), wave].sort((a, b) => a.index - b.index);
  }
  return wave;
}

export function addTaskToBatch(batch, item, defaults = {}) {
  const wave = (batch.waves ?? []).sort((a, b) => a.index - b.index)[0] ?? ensureWave(batch, 1);
  const existing = batch.tasks ?? [];
  const task = createTaskFromItem(item, {
    waveId: item.waveId || wave.id,
    order: existing.filter((t) => t.waveId === (item.waveId || wave.id)).length,
    defaults,
  });
  batch.tasks = [...existing, task];
  batch.updatedAt = new Date().toISOString();
  return task;
}

export function removeTaskFromBatch(batch, taskId) {
  batch.tasks = (batch.tasks ?? []).filter((t) => t.id !== taskId);
  for (const t of batch.tasks) {
    if (t.worktree?.shareWithTaskId === taskId) {
      t.worktree.shareWithTaskId = "";
      t.worktree.mode = "new";
    }
  }
  batch.updatedAt = new Date().toISOString();
  return batch;
}

export function addWaveToBatch(batch, title = null) {
  const maxIdx = Math.max(0, ...(batch.waves ?? []).map((w) => w.index || 0));
  const wave = createWave({ index: maxIdx + 1, title: title || `Wave ${maxIdx + 1}` });
  batch.waves = [...(batch.waves ?? []), wave].sort((a, b) => a.index - b.index);
  batch.updatedAt = new Date().toISOString();
  return wave;
}

export function isTaskEditable(task) {
  return Boolean(task && !TASK_LOCKED_STATES.has(task.status));
}

export function isBatchArchived(batch) {
  return Boolean(batch?.archived);
}

/** The staging flag has a meaning only in a draft: a batch that ran can still have it in its file. */
export function isStagingDraft(batch) {
  return Boolean(batch?.isStaging) && batch.status === "draft";
}

export function historySelection(batches, ids, archived) {
  return batches.filter(b => b.status === "done" &&
    Boolean(b.archived) === archived && ids.has(b.id));
}

export function toggleHistorySelection(selected, items) {
  const next = new Set(selected);
  const remove = items.every(b => next.has(b.id));
  for (const b of items) {
    if (remove) next.delete(b.id);
    else next.add(b.id);
  }
  return next;
}

export function canArchiveBatch(batch) {
  return batch?.status === "done" && !batch.archived;
}

export function canUnarchiveBatch(batch) {
  return batch?.status === "done" && Boolean(batch.archived);
}

export function canDeleteBatch(batch) {
  return Boolean(batch) && ((batch.status === "draft" && !batch.isStaging) || batch.status === "done");
}

export function archiveBatch(batch, now = new Date().toISOString()) {
  if (!batch || batch.status !== "done") return false;
  batch.archived = true;
  batch.archivedAt = now;
  batch.updatedAt = now;
  return true;
}

export function unarchiveBatch(batch, now = new Date().toISOString()) {
  if (!batch || !batch.archived) return false;
  batch.archived = false;
  batch.archivedAt = null;
  batch.updatedAt = now;
  return true;
}

/** Determine whether a task may enable PR auto-merge (dedicated worktree or final task in a shared worktree). */
export function isTaskEligibleForAutoMerge(batch, task) {
  if (!batch?.autoMergePr) {
    return { eligible: false, reason: "auto-merge disabled for batch", blockingKeys: [] };
  }
  if (!task) {
    return { eligible: false, reason: "missing task", blockingKeys: [] };
  }
  if (task.kind === "qa") {
    return { eligible: false, reason: "QA verification task", blockingKeys: [] };
  }

  const tasks = Array.isArray(batch?.tasks) ? batch.tasks : [];
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const waveIndexMap = new Map((batch?.waves ?? []).map((w) => [w.id, w.index ?? 1]));
  const normPath = (p) => String(p ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

  const worktreeGroupKey = (t) => {
    const visited = new Set();
    let cur = t;
    while (cur && cur.worktree?.mode === "share" && cur.worktree?.shareWithTaskId && !visited.has(cur.id)) {
      visited.add(cur.id);
      const parent = taskMap.get(cur.worktree.shareWithTaskId);
      if (!parent) break;
      cur = parent;
    }
    if (cur?.worktree?.mode === "existing") {
      const id = String(cur.worktree.existingSpaceId || "").trim();
      const ep = normPath(cur.worktree.existingPath);
      if (id) return `existing:space:${id}`;
      if (ep) return `existing:path:${ep}`;
    }
    return `task:${cur?.id ?? t.id}`;
  };

  const targetKey = worktreeGroupKey(task);
  const group = tasks
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => t && t.status !== "cancelled" && worktreeGroupKey(t) === targetKey);

  if (group.length <= 1) {
    return { eligible: true, reason: "dedicated worktree", blockingKeys: [] };
  }

  group.sort((a, b) => {
    const wa = waveIndexMap.get(a.t.waveId) ?? 1;
    const wb = waveIndexMap.get(b.t.waveId) ?? 1;
    if (wa !== wb) return wa - wb;
    const oa = a.t.order ?? 0;
    const ob = b.t.order ?? 0;
    if (oa !== ob) return oa - ob;
    return a.idx - b.idx;
  });

  const pos = group.findIndex(({ t }) => t.id === task.id);
  const laterPending = (pos >= 0 ? group.slice(pos + 1) : group.filter(({ t }) => t.id !== task.id))
    .map(({ t }) => t)
    .filter((t) => t.status !== "done" && t.status !== "cancelled");

  if (laterPending.length > 0) {
    const blockingKeys = laterPending.map((t) => t.key || t.title || t.id);
    return {
      eligible: false,
      reason: `shared worktree has later task(s): ${blockingKeys.join(", ")}`,
      blockingKeys,
    };
  }

  return { eligible: true, reason: "last task sharing this worktree", blockingKeys: [] };
}

export function collectActiveDedupeKeys(batches = []) {
  const set = new Set();
  for (const b of batches) {
    if (!b || !BATCH_ACTIVE_STATES.has(b.status)) continue;
    for (const t of b.tasks ?? []) {
      if (t?.dedupeKey) set.add(t.dedupeKey);
    }
  }
  return [...set];
}

export function batchCounts(batch) {
  const tasks = batch?.tasks ?? [];
  let pending = 0;
  let queued = 0;
  let running = 0;
  let blocked = 0;
  let done = 0;
  let failed = 0;
  let rateLimited = 0;
  let cancelled = 0;
  for (const t of tasks) {
    if (t.status === "pending") pending++;
    else if (t.status === "queued") queued++;
    else if (t.status === "running") running++;
    else if (t.status === "blocked") blocked++;
    else if (t.status === "done") done++;
    else if (t.status === "failed") failed++;
    else if (t.status === "rate_limited") rateLimited++;
    else if (t.status === "cancelled") cancelled++;
  }
  return { total: tasks.length, pending, queued, running, blocked, done, failed, rateLimited, cancelled };
}

export function batchIndexEntry(batch) {
  const c = batchCounts(batch);
  return {
    id: batch.id,
    code: batchCode(batch),
    title: batch.title,
    status: batch.status,
    isStaging: Boolean(batch.isStaging),
    archived: Boolean(batch.archived),
    archivedAt: batch.archivedAt || null,
    startedAt: batch.startedAt || null,
    completedAt: batch.completedAt || null,
    executionMode: batch.executionMode || "deterministic",
    updatedAt: batch.updatedAt || "",
    taskCount: c.total,
    doneCount: c.done,
    runningCount: c.running,
    blockedCount: c.blocked,
    rateLimitedCount: c.rateLimited,
    failedCount: c.failed,
    cleanableCount: (batch.tasks ?? []).filter((t) => t.runtime?.createdByPilot && t.runtime?.worktreePath && t.runtime?.cleanup?.state !== "cleaned").length,
  };
}

export function formatBatchTimeRange(batch) {
  const pad2 = (n) => String(n).padStart(2, "0");
  const parse = (raw) => {
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isFinite(d.getTime()) ? d : null;
  };
  const fmtDayTime = (d) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const fmtTime = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const fmtFull = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

  const s = parse(batch?.startedAt);
  const e = parse(batch?.completedAt);
  if (s && e) {
    const sameDay = s.getFullYear() === e.getFullYear()
      && s.getMonth() === e.getMonth()
      && s.getDate() === e.getDate();
    return {
      short: sameDay ? `${fmtDayTime(s)} → ${fmtTime(e)}` : `${fmtDayTime(s)} → ${fmtDayTime(e)}`,
      full: `Started: ${fmtFull(s)}\nEnded: ${fmtFull(e)}`,
    };
  }
  if (s) {
    return { short: `Started ${fmtDayTime(s)}`, full: `Started: ${fmtFull(s)}` };
  }
  if (e) {
    return { short: `Ended ${fmtDayTime(e)}`, full: `Ended: ${fmtFull(e)}` };
  }
  return { short: "", full: "" };
}

export function sortBatchesForSidebar(batches = []) {
  const rank = (b) => {
    if (b?.status === "running") return 0;
    if (b?.status === "paused") return 1;
    if (b?.status === "draft") return 2;
    if (b?.status === "done") return b.archived ? 4 : 3;
    return 9;
  };
  return [...batches].sort((a, b) => {
    const oa = rank(a);
    const ob = rank(b);
    if (oa !== ob) return oa - ob;
    if (isStagingDraft(a) !== isStagingDraft(b)) return isStagingDraft(a) ? -1 : 1;
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  });
}

export function lockField(task, field) {
  const set = new Set(task.lockedFields ?? []);
  set.add(field);
  task.lockedFields = [...set];
}

export function unlockField(task, field) {
  task.lockedFields = (task.lockedFields ?? []).filter((f) => f !== field);
}

/** Local checkout that a `new` worktree uses on the target machine, or "". */
export function findRepoPath(task, repoCatalog = [], on = null) {
  if (task.repoPath && (!on || on === "local")) return task.repoPath;
  const want = String(task.repoRemote ?? "").trim().toLowerCase();
  if (want) {
    const match = repoCatalog.find((r) => String(r?.repoRemote ?? "").toLowerCase() === want)
      ?? repoCatalog.find((r) => String(r?.name ?? "").toLowerCase() === want.split("/").pop());
    if (match) {
      if (!on || on === "local") return match.localPath || match.machinePaths?.local || "";
      return match.machinePaths?.[on] || "";
    }
  }
  return task.repoPath || "";
}
