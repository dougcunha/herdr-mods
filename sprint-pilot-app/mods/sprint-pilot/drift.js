// Evidence correlation, status drift detection, and Needs-You aggregation.
// Pure JS (zero `herdr` imports — unit tested in Node).

import { extractIssueKeys } from "./model.js";

const SEVERITY_RANK = {
  agent_blocked: 0,
  reopened: 1,
  status_drift: 2,
  pr_feedback: 3,
  slack_pending: 4,
  new_comment: 5,
  agent_done: 6,
};

function ensureBucket(map, id) {
  if (!map.has(id)) map.set(id, { branches: [], agents: [], prs: [], commits: [] });
  return map.get(id);
}

/**
 * Correlate local git/agent/PR evidence against Jira WorkItems by issue key.
 * `rawEvidence`: `{ branches: [], agents: [], prs: [], commits: [] }`.
 */
export function correlateEvidence(workItems = [], rawEvidence = {}) {
  const byKey = new Map();
  const result = new Map();
  for (const item of workItems) {
    if (item?.kind !== "jira" || !item.jira?.key) continue;
    byKey.set(item.jira.key.toUpperCase(), item.id);
    result.set(item.id, { branches: [], agents: [], prs: [], commits: [] });
  }

  const pushMatched = (field, entry, ...texts) => {
    const matched = new Set();
    for (const t of texts) {
      for (const k of extractIssueKeys(t)) {
        const id = byKey.get(k);
        if (id) matched.add(id);
      }
    }
    for (const id of matched) {
      ensureBucket(result, id)[field].push(entry);
    }
  };

  for (const b of rawEvidence.branches ?? []) {
    pushMatched("branches", b, b?.branch, b?.path);
  }
  for (const a of rawEvidence.agents ?? []) {
    pushMatched("agents", a, a?.branch, a?.title, a?.cwd, a?.tabName);
  }
  for (const pr of rawEvidence.prs ?? []) {
    pushMatched("prs", pr, pr?.headRefName, pr?.title);
  }
  for (const c of rawEvidence.commits ?? []) {
    pushMatched("commits", c, c?.subject, c?.branch);
  }
  return result;
}

const sameName = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/**
 * Detect status drift for one Jira WorkItem given its correlated evidence and project status mapping.
 * Returns `{ kind, suggestedStatus, candidates, reason }` or `null`.
 */
export function detectDrift(workItem, itemEvidence = {}, mapping = {}, step = null) {
  if (!workItem || workItem.kind !== "jira") return null;
  const cat = String(workItem.statusCategory ?? "new").toLowerCase();
  const curStatus = String(workItem.status ?? "").trim();
  if (cat === "done") return null;

  const branches = itemEvidence.branches ?? [];
  const agents = itemEvidence.agents ?? [];
  const prs = itemEvidence.prs ?? [];
  const commits = itemEvidence.commits ?? [];

  const startedTarget = mapping.started || "In Progress";
  const readyTarget = mapping.readyForTest || "Ready to Test";
  const subtaskDoneTarget = mapping.subtaskDone || "Done";
  const startedCandidates = mapping.startedCandidates ?? [startedTarget];
  const readyCandidates = mapping.readyCandidates ?? [readyTarget];
  const subtaskDoneCandidates = mapping.subtaskDoneCandidates ?? [subtaskDoneTarget];
  const isSubtask = Boolean(workItem.jira?.subtask) || /^sub[- ]?(task|tarefa)/i.test(String(workItem.jira?.issueType ?? ""));

  // Case 1: Work already started locally, but Jira is still in a "To Do" / "new" status.
  if (cat === "new") {
    if (sameName(curStatus, startedTarget)) return null;
    const parts = [];
    const activeAgent = agents.find((a) => ["working", "blocked", "done", "idle"].includes(a?.status));
    if (activeAgent) parts.push(`Agent (${activeAgent.status}) in ${activeAgent.tabName || activeAgent.branch || activeAgent.address}`);
    const wt = branches.find((b) => b?.worktree) ?? branches[0];
    if (wt) parts.push(`${wt.worktree ? "Worktree" : "Branch"} ${wt.branch}`);
    if (commits.length) parts.push(`${commits.length} recent commit${commits.length === 1 ? "" : "s"}`);
    if (prs.length) parts.push(`PR #${prs[0].number} open`);
    if (parts.length) {
      return {
        kind: "should_start",
        suggestedStatus: startedTarget,
        candidates: startedCandidates,
        targetCategory: "indeterminate",
        reason: parts.join(" · "),
      };
    }
  }

  // Case 2: Work appears ready/completed, but Jira is still "In Progress" / "indeterminate".
  if (cat === "indeterminate") {
    // Subtasks typically skip Ready to Test (To Do -> In Progress -> Done).
    // Only flag drift on completion signals (merged PR, done agent + commits, or explicit step marker).
    if (isSubtask) {
      const parts = [];
      const mergedPr = prs.find((pr) => pr?.state === "MERGED");
      const doneAgent = agents.find((a) => a?.status === "done");
      if (step?.readyForJiraTransition) {
        parts.push(`Step marked ready (${step.readyForJiraTransition})`);
      }
      if (mergedPr) {
        parts.push(`PR #${mergedPr.number} merged`);
      }
      if (doneAgent && (commits.length > 0 || mergedPr)) {
        parts.push(`Agent done on ${doneAgent.branch || "branch"}`);
      }
      if (parts.length) {
        const target = step?.readyForJiraTransition || subtaskDoneTarget;
        return {
          kind: "subtask_done",
          suggestedStatus: target,
          candidates: step?.readyForJiraTransition ? [step.readyForJiraTransition, ...subtaskDoneCandidates] : subtaskDoneCandidates,
          targetCategory: "done",
          reason: parts.join(" · "),
        };
      }
      return null;
    }

    if (sameName(curStatus, readyTarget) || readyCandidates.some((c) => sameName(c, curStatus))) return null;
    const parts = [];
    const nonDraftPr = prs.find((pr) => !pr?.isDraft && (pr.state === "OPEN" || pr.state === "MERGED" || !pr.state));
    const doneAgent = agents.find((a) => a?.status === "done");
    if (step?.readyForJiraTransition) {
      parts.push(`Step marked ready (${step.readyForJiraTransition})`);
    }
    if (nonDraftPr) {
      parts.push(`PR #${nonDraftPr.number} ${nonDraftPr.state === "MERGED" ? "merged" : "open"}`);
    }
    if (doneAgent && (commits.length > 0 || nonDraftPr)) {
      parts.push(`Agent done on ${doneAgent.branch || "branch"}`);
    }
    if (parts.length) {
      return {
        kind: "ready_for_test",
        suggestedStatus: step?.readyForJiraTransition || readyTarget,
        candidates: step?.readyForJiraTransition ? [step.readyForJiraTransition, ...readyCandidates] : readyCandidates,
        reason: parts.join(" · "),
      };
    }
  }

  return null;
}

/** Pick the best matching available Jira transition for a detected drift object. */
export function matchTransition(transitions = [], drift = null) {
  if (!drift || !Array.isArray(transitions) || !transitions.length) return null;
  const targets = [drift.suggestedStatus, ...(drift.candidates ?? [])].filter(Boolean);
  for (const target of targets) {
    const exact = transitions.find((tr) => sameName(tr?.to, target) || sameName(tr?.name, target));
    if (exact) return exact;
  }
  for (const target of targets) {
    const low = String(target).toLowerCase();
    const partial = transitions.find((tr) => String(tr?.to ?? "").toLowerCase().includes(low) || String(tr?.name ?? "").toLowerCase().includes(low));
    if (partial) return partial;
  }
  if (drift.targetCategory) {
    const byCat = transitions.find((tr) => String(tr?.category ?? "").toLowerCase() === String(drift.targetCategory).toLowerCase());
    if (byCat) return byCat;
  }
  return null;
}

/** Find a step in an ExecutionPlan by WorkItem id. */
function stepIndexByWorkItem(plan) {
  const map = new Map();
  for (const w of plan?.waves ?? []) {
    for (const tr of w?.tracks ?? []) {
      for (const s of tr?.steps ?? []) {
        if (s?.workItemId && !map.has(s.workItemId)) map.set(s.workItemId, s);
      }
    }
  }
  return map;
}

/** Build the prioritized Needs-You list combining reopened issues, drift, agents, PRs, Slack, and comments. */
export function buildNeedsYou(workItems = [], evidenceMap = new Map(), driftMap = new Map(), plan = null, nowMs = Date.now()) {
  const items = [];
  const steps = stepIndexByWorkItem(plan);

  for (const wi of workItems) {
    if (!wi || wi.handled) continue;
    if (wi.snoozedUntil) {
      const untilMs = new Date(wi.snoozedUntil).getTime();
      if (Number.isFinite(untilMs) && untilMs > nowMs) continue;
    }

    if (wi.kind === "slack" && wi.slack) {
      const parts = [wi.slack.author || "Someone", wi.slack.signal || "mention"];
      if (wi.linkedJiraKey) parts.push(`linked to ${wi.linkedJiraKey}`);
      items.push({
        id: `ny:slack:${wi.id}`,
        kind: "slack_pending",
        severity: SEVERITY_RANK.slack_pending,
        workItemId: wi.id,
        key: wi.slack.channelName || "Slack",
        title: wi.title,
        detail: parts.join(" · "),
        drift: null,
        agent: null,
        pr: null,
        slack: wi.slack,
        url: wi.slack.deepLink || wi.url,
        permalink: wi.slack.permalink || "",
      });
      continue;
    }

    const key = wi.jira?.key ?? wi.id;
    const ev = evidenceMap.get(wi.id) ?? { branches: [], agents: [], prs: [], commits: [] };
    const drift = driftMap.get(wi.id) ?? null;
    const step = steps.get(wi.id) ?? null;

    for (const a of ev.agents) {
      if (a?.status === "blocked") {
        items.push({
          id: `ny:agent_blocked:${wi.id}:${a.address}`,
          kind: "agent_blocked",
          severity: SEVERITY_RANK.agent_blocked,
          workItemId: wi.id,
          key,
          title: wi.title,
          detail: `Agent blocked in ${a.tabName || a.branch || a.address}`,
          drift: null,
          agent: a,
          pr: null,
          url: wi.url,
        });
      }
    }

    if (wi.jira?.reopened) {
      items.push({
        id: `ny:reopened:${wi.id}`,
        kind: "reopened",
        severity: SEVERITY_RANK.reopened,
        workItemId: wi.id,
        key,
        title: wi.title,
        detail: `Reopened · currently ${wi.status || "Open"}`,
        drift,
        agent: ev.agents[0] ?? null,
        pr: ev.prs[0] ?? null,
        url: wi.url,
      });
    }

    if (drift) {
      items.push({
        id: `ny:drift:${wi.id}`,
        kind: "status_drift",
        severity: SEVERITY_RANK.status_drift,
        workItemId: wi.id,
        key,
        title: wi.title,
        detail: `${wi.status} → ${drift.suggestedStatus} · ${drift.reason}`,
        drift,
        agent: ev.agents[0] ?? null,
        pr: ev.prs[0] ?? null,
        url: wi.url,
      });
    }

    for (const pr of ev.prs) {
      const needsFix = pr?.reviewDecision === "CHANGES_REQUESTED" || pr?.mergeable === "CONFLICTING";
      if (needsFix) {
        const why = pr.mergeable === "CONFLICTING" ? "merge conflict" : "changes requested";
        items.push({
          id: `ny:pr:${wi.id}:${pr.number}`,
          kind: "pr_feedback",
          severity: SEVERITY_RANK.pr_feedback,
          workItemId: wi.id,
          key,
          title: wi.title,
          detail: `PR #${pr.number} · ${why}`,
          drift: null,
          agent: ev.agents[0] ?? null,
          pr,
          url: pr.url || wi.url,
        });
      }
    }

    if (wi.jira?.lastOtherCommentAt) {
      const who = wi.jira.lastOtherCommentAuthor || "Someone";
      const snippet = wi.jira.lastOtherCommentSnippet ? `: "${wi.jira.lastOtherCommentSnippet}"` : "";
      items.push({
        id: `ny:comment:${wi.id}`,
        kind: "new_comment",
        severity: SEVERITY_RANK.new_comment,
        workItemId: wi.id,
        key,
        title: wi.title,
        detail: `${who} commented${snippet}`,
        drift: null,
        agent: ev.agents[0] ?? null,
        pr: null,
        url: wi.url,
      });
    }

    for (const a of ev.agents) {
      if (a?.status === "done") {
        items.push({
          id: `ny:agent_done:${wi.id}:${a.address}`,
          kind: "agent_done",
          severity: SEVERITY_RANK.agent_done,
          workItemId: wi.id,
          key,
          title: wi.title,
          detail: `Agent finished in ${a.tabName || a.branch || a.address}`,
          drift,
          agent: a,
          pr: ev.prs[0] ?? null,
          url: wi.url,
        });
      }
    }

    if (step?.needsDecision) {
      items.push({
        id: `ny:decision:${wi.id}`,
        kind: "agent_blocked",
        severity: SEVERITY_RANK.agent_blocked,
        workItemId: wi.id,
        key,
        title: wi.title,
        detail: `Decision needed: ${step.needsDecision}`,
        drift: null,
        agent: ev.agents[0] ?? null,
        pr: null,
        url: wi.url,
      });
    }
  }

  items.sort((a, b) => a.severity - b.severity || String(a.key).localeCompare(String(b.key)));
  return items;
}
