// Pure AI Strategy model: payload, prompt, JSON extraction, validation, diff preview, and apply.
// Zero herdr/gpui imports: tested directly with `node --test`.

import { findShareCycles, resolveShareRoot } from "./scheduler.js";
import { ensureWave, isTaskEditable, normalizeRemote, normalizeBatchCode, normalizeBatchTitle, batchCode, findRepoPath } from "./model.js";

const normPath = (p) => String(p ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "");
const baseName = (p) => normPath(p).split("/").filter(Boolean).pop() ?? "";

/** Match a proposed repository reference against the discovered repo catalog. */
export function matchCatalogRepo(prop, repoCatalog = []) {
  const list = Array.isArray(repoCatalog) ? repoCatalog : [];
  if (!list.length || !prop) return null;

  const wantPath = normPath(prop.repoPath).toLowerCase();
  if (wantPath) {
    const byPath = list.find((r) => {
      if (normPath(r?.localPath).toLowerCase() === wantPath) return true;
      return Object.values(r?.machinePaths ?? {}).some((mp) => normPath(mp).toLowerCase() === wantPath);
    });
    if (byPath) return byPath;
  }

  const wantRemote = normalizeRemote(prop.repoRemote);
  if (wantRemote) {
    const byRemote = list.find((r) => r?.repoRemote && normalizeRemote(r.repoRemote) === wantRemote);
    if (byRemote) return byRemote;
  }

  const wantName = String(prop.repoName || prop.repo || "").trim().toLowerCase();
  if (wantName) {
    const byName = list.find((r) => (
      String(r?.name ?? "").trim().toLowerCase() === wantName
      || baseName(r?.localPath).toLowerCase() === wantName
    ));
    if (byName) return byName;
  }

  return null;
}

/** Build compact JSON payload sent to Fast (metadata) or Deep (metadata + repos) AI Strategy. */
export function buildStrategyPayload({
  batch,
  repoCatalog = [],
  machines = [],
  allowedProviders = ["claude", "codex"],
  mode = "fast",
  sddCommandTemplate = "",
  hotfixCommandTemplate = "",
  qaCommandTemplate = "",
}) {
  return {
    mode: mode === "deep" ? "deep" : "fast",
    batchId: batch?.id || "",
    batchCode: batchCode(batch),
    batchCodeLocked: Boolean(batch?.codeLocked),
    batchTitle: batch?.title || "",
    batchTitleLocked: Boolean(batch?.titleLocked),
    sddCommandTemplate: String(sddCommandTemplate || ""),
    hotfixCommandTemplate: String(hotfixCommandTemplate || ""),
    qaCommandTemplate: String(qaCommandTemplate || ""),
    allowedProviders: allowedProviders.map((p) => String(p).trim().toLowerCase()).filter(Boolean),
    machines: machines.filter((m) => !m.excluded && m.online).map((m) => ({
      id: m.id, os: m.os, limit: m.limit, workingAgents: m.workingAgents,
    })),
    repos: repoCatalog.map((r) => ({
      name: r.name,
      repoRemote: r.repoRemote || "",
      localPath: r.localPath || "",
      machine: r.machine || "local",
      osRequirement: r.osRequirement || "any",
      stack: r.stack || "",
    })),
    tasks: (batch?.tasks ?? []).map((t) => ({
      id: t.id,
      source: t.source,
      key: t.key,
      title: t.title,
      status: t.status,
      lockedFields: t.lockedFields ?? [],
      issueMeta: {
        issueType: t.issueMeta?.issueType || "",
        status: t.issueMeta?.status || "",
        priority: t.issueMeta?.priority || "",
        components: Array.isArray(t.issueMeta?.components) ? t.issueMeta.components : [],
        labels: t.issueMeta?.labels || [],
        description: String(t.issueMeta?.description || "").slice(0, 1200),
      },
      current: {
        kind: t.kind === "qa" ? "qa" : "impl",
        waveIndex: (batch.waves ?? []).find((w) => w.id === t.waveId)?.index ?? 1,
        repoPath: t.repoPath || "",
        repoRemote: t.repoRemote || "",
        machine: t.machine,
        worktreeMode: t.worktree?.mode,
        branch: t.worktree?.branch,
        shareWithTaskId: t.worktree?.shareWithTaskId,
        provider: t.agent?.provider,
        model: t.agent?.model,
        effort: t.agent?.effort,
        preset: t.command?.preset,
        command: t.command?.text,
      },
    })),
  };
}

/** Build the headless prompt instructing the agent to write a valid proposal JSON file. */
export function buildStrategyPrompt({
  mode,
  contextFile,
  outputFile,
  repoPaths = [],
  sddCommandTemplate = "",
  hotfixCommandTemplate = "",
  qaCommandTemplate = "",
  strategyInstructions = "",
}) {
  const deepNote = mode === "deep" && repoPaths.length
    ? `\nDeep mode: inspect the relevant local repositories (${repoPaths.join(", ")}) to check files/components that tasks may share, so dependent tasks use sequential Waves or shareWithTaskId instead of colliding.`
    : "\nFast mode: rely only on the task metadata, repo catalog, and machine list in the context file.";
  const sddExample = String(sddCommandTemplate || "").trim()
    ? `with \`${String(sddCommandTemplate).trim()}\` (\`{key}\` substituted)`
    : "with a concise spec-driven implementation prompt";
  const hotfixExample = String(hotfixCommandTemplate || "").trim()
    ? `with \`${String(hotfixCommandTemplate).trim()}\` (\`{key}\` substituted)`
    : "with a concise targeted hotfix prompt based on the production branch";
  const qaExample = String(qaCommandTemplate || "").trim()
    ? `using \`${String(qaCommandTemplate).trim()}\` with \`{key}\` substituted`
    : "with a QA verification prompt that reads the issue's test script and executes all automatable tests";
  const extra = String(strategyInstructions ?? "").trim();
  return [
    "You are Pilot AI Strategy planner.",
    `Read the JSON context file at: ${contextFile}`,
    deepNote,
    "",
    `Write ONLY valid JSON (no markdown fences) to: ${outputFile}`,
    "Schema:",
    '{ "summary": "1-2 sentences", "batchCode": "SHORT-ID", "batchTitle": "Short title", "tasks": [ { "id": "<taskId>", "kind": "impl|qa", "waveIndex": 1, "repoName": "...", "repoPath": "...", "repoRemote": "...", "machine": "local", "worktreeMode": "new|share", "shareWithTaskId": "", "branch": "...", "provider": "...", "model": "", "effort": "", "preset": "sdd|hotfix|qa|work|plan|investigate|custom", "command": "...", "reason": "..." } ] }',
    "",
    "Rules:",
    "- Use ONLY providers listed in allowedProviders.",
    "- Batch identifier: when `batchCodeLocked` is false, suggest a short, readable uppercase `batchCode` (2-12 chars, A-Z/0-9/-, e.g. `PERMS`, `FISCAL`, `AUTH-FIX`, `QA-S12`) summarizing the batch theme; it is used as `[CODE]` prefix on all agent tabs. Leave empty if `batchCodeLocked` is true.",
    "- Batch title: when `batchTitleLocked` is false, ALWAYS suggest a `batchTitle` that says what the tasks of this batch have in common (2-6 words, at most 40 characters, in the language of the task titles). Do not use generic names (`Staging`, `Batch 3`, `Sprint tasks`), issue keys, or the `batchCode`. Leave empty if `batchTitleLocked` is true.",
    "- Repository discovery: for every task without \"repo\" in lockedFields, infer the matching repository from `repos` using task title prefixes (e.g. [API], [Web], [Billing]), Jira `components`, `labels`, and `description`. Set `repoPath` (exact `localPath` from `repos`) and `repoName` (plus `repoRemote` when present). Replace `current.repoPath` when it looks unrelated or inherited from staging.",
    `- Jira status (Ready to test / QA): if \`issueMeta.status\` indicates QA testing (\`Ready to test\`, \`In test\`, \`Awaiting QA\`, etc.), set \`"kind": "qa"\`, \`"preset": "qa"\`, and \`"command"\` ${qaExample}. Otherwise set \`"kind": "impl"\`.`,
    `- Jira issue type (Bug / Emergency): for \`kind: "impl"\` Jira tasks, if \`issueMeta.issueType\` is \`Emergency\`, \`Hotfix\`, \`Incident\`, or \`Bug\` (especially production or urgent bugs), suggest \`"preset": "hotfix"\` ${hotfixExample} and explain why in \`reason\`. For standard improvements/features/stories/technical tasks, use \`"preset": "sdd"\` ${sddExample}.`,
    "- Base branch policy: use `main`/`master` as the default base branch for features and standard tasks; use `production` ONLY as the base branch for `hotfix` tasks.",
    "- Tasks that touch different worktrees in the same Wave run in parallel; tasks that must share a worktree use worktreeMode: \"share\" with a valid shareWithTaskId (no cycles).",
    "- Never propose changes to lockedFields.",
    ...(extra ? ["", "Team / Workspace Strategy Rules:", extra] : []),
  ].join("\n");
}

/** Extract JSON object from raw file content or fenced stdout. */
export function extractJsonProposal(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch { /* try fenced/substring */ }
  const fence = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(text);
  if (fence) {
    try { return JSON.parse(fence[1]); } catch { /* try braces */ }
  }
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) {
    try { return JSON.parse(text.slice(first, last + 1)); } catch { return null; }
  }
  return null;
}

const VALID_PRESETS = new Set(["sdd", "hotfix", "qa", "work", "plan", "investigate", "custom"]);

/** Validate proposal against batch tasks, allowed providers, lockedFields, and share cycles. */
export function validateProposal(batch, proposal, { allowedProviders = ["claude", "codex"], repoCatalog = [] } = {}) {
  if (!proposal || typeof proposal !== "object" || !Array.isArray(proposal.tasks)) {
    return { ok: false, error: "Proposal JSON is missing a tasks array.", changes: [] };
  }
  const allowed = new Set(allowedProviders.map((p) => String(p).trim().toLowerCase()).filter(Boolean));
  const taskMap = new Map((batch?.tasks ?? []).map((t) => [t.id, t]));
  const changes = [];
  const warnings = [];

  for (const prop of proposal.tasks) {
    const task = taskMap.get(prop?.id);
    if (!task) continue;
    if (!isTaskEditable(task)) {
      warnings.push(`Skipped locked/active task ${task.key || task.id}`);
      continue;
    }
    const locked = new Set(task.lockedFields ?? []);
    const patch = {};
    const curWave = (batch.waves ?? []).find((w) => w.id === task.waveId)?.index ?? 1;

    if (!locked.has("wave") && Number.isInteger(prop.waveIndex) && prop.waveIndex >= 1 && prop.waveIndex !== curWave) {
      patch.waveIndex = prop.waveIndex;
    }
    if (!locked.has("repo")) {
      const matched = matchCatalogRepo(prop, repoCatalog);
      const nextPath = matched
        ? normPath(matched.localPath || matched.machinePaths?.[matched.machine] || "")
        : normPath(prop.repoPath);
      const nextRemote = matched
        ? normalizeRemote(matched.repoRemote || "")
        : normalizeRemote(prop.repoRemote);
      if (nextPath && nextPath !== task.repoPath) patch.repoPath = nextPath;
      if (nextRemote && nextRemote !== task.repoRemote) patch.repoRemote = nextRemote;
      if (matched?.machine && matched.machine !== task.machine && !locked.has("machine") && !prop.machine) {
        patch.machine = matched.machine;
      }
    }
    if (!locked.has("machine") && typeof prop.machine === "string" && prop.machine.trim() && prop.machine.trim() !== task.machine) {
      patch.machine = prop.machine.trim();
    }
    if (!locked.has("worktree")) {
      const mode = prop.worktreeMode === "share" ? "share" : prop.worktreeMode === "new" ? "new" : task.worktree?.mode;
      if (mode === "share" && prop.shareWithTaskId && taskMap.has(prop.shareWithTaskId) && prop.shareWithTaskId !== task.id) {
        if (task.worktree?.mode !== "share" || task.worktree?.shareWithTaskId !== prop.shareWithTaskId) {
          patch.worktreeMode = "share";
          patch.shareWithTaskId = prop.shareWithTaskId;
        }
      } else if (mode === "new" && typeof prop.branch === "string" && prop.branch.trim() && prop.branch.trim() !== task.worktree?.branch) {
        patch.worktreeMode = "new";
        patch.branch = prop.branch.trim();
        patch.shareWithTaskId = "";
      }
    }
    if (!locked.has("agent")) {
      const prov = String(prop.provider ?? "").trim().toLowerCase();
      if (prov && allowed.has(prov) && prov !== task.agent?.provider) {
        patch.provider = prov;
      } else if (prov && !allowed.has(prov)) {
        warnings.push(`Ignored disallowed provider "${prov}" for ${task.key || task.id}`);
      }
      if (typeof prop.model === "string" && prop.model.trim() !== task.agent?.model) {
        patch.model = prop.model.trim();
      }
      if (typeof prop.effort === "string" && prop.effort.trim() !== task.agent?.effort) {
        patch.effort = prop.effort.trim();
      }
    }
    if (!locked.has("command")) {
      const nextKind = prop.kind === "qa" || prop.kind === "impl"
        ? prop.kind
        : (prop.preset === "qa" ? "qa" : (prop.preset === "sdd" || prop.preset === "hotfix" ? "impl" : ""));
      if (nextKind && !locked.has("kind") && nextKind !== (task.kind || "impl")) {
        patch.kind = nextKind;
      }
      const preset = VALID_PRESETS.has(prop.preset) ? prop.preset : task.command?.preset;
      const cmd = typeof prop.command === "string" ? prop.command.trim() : "";
      if (VALID_PRESETS.has(prop.preset) && prop.preset !== task.command?.preset) {
        patch.preset = preset;
      }
      if (cmd && cmd !== task.command?.text) {
        patch.preset = preset;
        patch.command = cmd;
      }
    } else if (!locked.has("kind") && (prop.kind === "qa" || prop.kind === "impl") && prop.kind !== (task.kind || "impl")) {
      patch.kind = prop.kind;
    }

    if (Object.keys(patch).length > 0) {
      changes.push({
        taskId: task.id,
        label: task.key || task.title || task.id,
        patch,
        reason: String(prop.reason ?? "").trim(),
      });
    }
  }

  // Test for share cycles on a cloned batch before accepting.
  const sim = JSON.parse(JSON.stringify(batch));
  applyChangesToBatch(sim, changes);
  const cycles = findShareCycles(sim);
  if (cycles.length) {
    return { ok: false, error: `Proposal introduces a circular worktree share dependency (${cycles.join(", ")}).`, changes: [], warnings };
  }

  let nextBatchCode = "";
  if (!batch?.codeLocked && typeof proposal.batchCode === "string") {
    const norm = normalizeBatchCode(proposal.batchCode);
    if (norm && norm !== batchCode(batch)) nextBatchCode = norm;
  }
  let nextTitle = "";
  if (!batch?.titleLocked && typeof proposal.batchTitle === "string") {
    const title = normalizeBatchTitle(proposal.batchTitle);
    if (title !== batch?.title) nextTitle = title;
  }

  return {
    ok: true,
    summary: String(proposal.summary ?? "").trim() || `${changes.length} task updates proposed`,
    batchCode: nextBatchCode,
    batchTitle: nextTitle,
    changes,
    warnings,
  };
}

/** Format human-readable field-level diff entries for the preview banner. */
export function computeStrategyDiff(batch, changes = []) {
  const map = new Map((batch?.tasks ?? []).map((t) => [t.id, t]));
  const rows = [];
  for (const ch of changes) {
    const t = map.get(ch.taskId);
    if (!t) continue;
    const fields = [];
    for (const [k, nextVal] of Object.entries(ch.patch)) {
      let prevVal = "";
      let shownNext = String(nextVal).slice(0, 60);
      if (k === "waveIndex") prevVal = (batch.waves ?? []).find((w) => w.id === t.waveId)?.index ?? 1;
      else if (k === "kind") prevVal = t.kind || "impl";
      else if (k === "repoPath") {
        prevVal = t.repoPath ? baseName(t.repoPath) : "(unset)";
        shownNext = baseName(nextVal) || String(nextVal).slice(0, 60);
      } else if (k === "repoRemote") prevVal = t.repoRemote || "(unset)";
      else if (k === "machine") prevVal = t.machine || "local";
      else if (k === "worktreeMode") prevVal = t.worktree?.mode;
      else if (k === "shareWithTaskId") prevVal = t.worktree?.shareWithTaskId || "(none)";
      else if (k === "branch") prevVal = t.worktree?.branch || "(auto)";
      else if (k === "provider") prevVal = t.agent?.provider;
      else if (k === "model") prevVal = t.agent?.model || "(default)";
      else if (k === "effort") prevVal = t.agent?.effort || "(default)";
      else if (k === "preset") prevVal = t.command?.preset;
      else if (k === "command") prevVal = (t.command?.text || "").slice(0, 60);
      fields.push({ field: k, from: String(prevVal), to: shownNext });
    }
    rows.push({ taskId: ch.taskId, label: ch.label, reason: ch.reason, fields });
  }
  return rows;
}

/** Apply validated diff changes onto a batch in place. */
export function applyChangesToBatch(batch, changes = [], { batchCode: nextCode = "", batchTitle: nextTitle = "" } = {}) {
  if (nextCode && !batch.codeLocked) {
    const norm = normalizeBatchCode(nextCode);
    if (norm) batch.code = norm;
  }
  if (nextTitle && !batch.titleLocked) batch.title = normalizeBatchTitle(nextTitle) || batch.title;
  const map = new Map((batch?.tasks ?? []).map((t) => [t.id, t]));
  let applied = 0;
  for (const ch of changes) {
    const t = map.get(ch.taskId);
    if (!t || !isTaskEditable(t)) continue;
    const p = ch.patch;
    if (p.waveIndex != null) t.waveId = ensureWave(batch, p.waveIndex).id;
    if (p.kind != null) t.kind = p.kind;
    if (p.repoPath != null) t.repoPath = p.repoPath;
    if (p.repoRemote != null) t.repoRemote = p.repoRemote;
    if (p.machine != null) t.machine = p.machine;
    if (p.worktreeMode != null) t.worktree.mode = p.worktreeMode;
    if (p.shareWithTaskId != null) t.worktree.shareWithTaskId = p.shareWithTaskId;
    if (p.branch != null) t.worktree.branch = p.branch;
    if (p.provider != null) t.agent.provider = p.provider;
    if (p.model != null) t.agent.model = p.model;
    if (p.effort != null) t.agent.effort = p.effort;
    if (p.preset != null) t.command.preset = p.preset;
    if (p.command != null) { t.command.text = p.command; t.command.customized = true; }
    applied++;
  }
  batch.updatedAt = new Date().toISOString();
  return applied;
}

/**
 * Tasks that cannot start yet, with the names of the empty strategy fields.
 * Model, effort, base branch, account and fallback have valid defaults.
 */
export function strategyGaps(batch, repoCatalog = [], liveSpaceIds = null) {
  const tasks = batch?.tasks ?? [];
  const map = new Map(tasks.map((t) => [t.id, t]));
  const blank = (v) => !String(v ?? "").trim();
  const gaps = [];
  for (const t of tasks) {
    if (!isTaskEditable(t)) continue;
    const wt = t.worktree ?? {};
    const on = t.machine && t.machine !== "local" ? t.machine : null;
    const missing = [];
    if (wt.mode === "existing") {
      const closed = !blank(wt.existingSpaceId) && liveSpaceIds && !liveSpaceIds.includes(wt.existingSpaceId);
      if (closed || (blank(wt.existingSpaceId) && blank(wt.existingPath))) missing.push("open space");
    } else if (wt.mode === "share") {
      if (blank(wt.shareWithTaskId) || wt.shareWithTaskId === t.id || !resolveShareRoot(t, map)) missing.push("shared task");
    } else {
      if (blank(findRepoPath(t, repoCatalog, on))) {
        // The editor shows a repository for a remote alone, so name the checkout.
        const named = !blank(t.repoPath) || !blank(t.repoRemote);
        missing.push(named ? `repository checkout on ${on ?? "this machine"}` : "repository");
      }
      if (blank(wt.branch)) missing.push("branch");
    }
    if (blank(t.agent?.provider)) missing.push("agent");
    if (blank(t.command?.text)) missing.push("command");
    if (missing.length) gaps.push({ taskId: t.id, label: t.key || t.title || t.id, missing });
  }
  return gaps;
}

/** Short text for tooltips and toasts, for at most 3 tasks. */
export function describeGaps(gaps = []) {
  const lines = gaps.slice(0, 3).map((g) => `${g.label}: ${g.missing.join(", ")}`);
  if (gaps.length > 3) lines.push(`and ${gaps.length - 3} more`);
  return lines.join("\n");
}

export function formatElapsed(startedAt, now = Date.now()) {
  const sec = Math.max(0, Math.floor((now - (startedAt || now)) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}
