// Example data for visual verification (`herdr-app do sprint-pilot.demo`).
// Uses only fake `example.atlassian.net` and `D:/MyProjects/` placeholders.

import { correlateEvidence, detectDrift, buildNeedsYou } from "./drift.js";
import { buildDeterministicPlan } from "./planner.js";
import { resolveProjectStatusMapping } from "./model.js";
import { slackMessageToWorkItem, createAdhocWorkItem, capabilitiesOf, parseScopes } from "./slack-model.js";
import { assignSuggestedMachines } from "./machines-model.js";

export function demoSnapshot() {
  const site = "example.atlassian.net";
  const workItems = [
    {
      id: "jira:PROJ-101",
      kind: "jira",
      title: "Fix rounding error on partial refunds",
      priority: "highest",
      priorityName: "Highest",
      status: "To Do",
      statusCategory: "new",
      url: `https://${site}/browse/PROJ-101`,
      jira: {
        site, project: "PROJ", key: "PROJ-101", sprint: "Sprint 42", sprintState: "active",
        issueType: "Bug", assignee: "me", assigneeName: "Alex Dev", reopened: true,
        lastOtherCommentAt: "2026-12-28T10:15:00Z", lastOtherCommentAuthor: "QA Team",
        lastOtherCommentSnippet: "Still off by 0.01 on split tax refunds",
        components: ["Billing API"], parentKey: "PROJ-100", points: 3, links: [],
      },
      slack: null, linkedJiraKey: null, repoHint: "github.com/example/billing-api", notes: "", handled: false,
    },
    {
      id: "jira:PROJ-102",
      kind: "jira",
      title: "Add idempotency key header to checkout endpoint",
      priority: "high",
      priorityName: "High",
      status: "In Progress",
      statusCategory: "indeterminate",
      url: `https://${site}/browse/PROJ-102`,
      jira: {
        site, project: "PROJ", key: "PROJ-102", sprint: "Sprint 42", sprintState: "active",
        issueType: "Story", assignee: "me", assigneeName: "Alex Dev", reopened: false,
        lastOtherCommentAt: null, components: ["Billing API"], parentKey: "PROJ-100", points: 5,
        links: [{ type: "blocks", key: "PROJ-104", done: false }],
      },
      slack: null, linkedJiraKey: null, repoHint: "github.com/example/billing-api", notes: "", handled: false,
    },
    {
      id: "jira:PROJ-103",
      kind: "jira",
      title: "Fix fiscal receipt layout in Windows POS client",
      priority: "high",
      priorityName: "High",
      status: "To Do",
      statusCategory: "new",
      url: `https://${site}/browse/PROJ-103`,
      jira: {
        site, project: "PROJ", key: "PROJ-103", sprint: "Sprint 42", sprintState: "active",
        issueType: "Task", assignee: "me", assigneeName: "Alex Dev", reopened: false,
        lastOtherCommentAt: null, components: ["POS"], parentKey: null, points: 2, links: [],
      },
      slack: null, linkedJiraKey: null, repoHint: "github.com/example/pos-client", notes: "", handled: false,
    },
    {
      id: "jira:PROJ-104",
      kind: "jira",
      title: "Document idempotency contract in API guide",
      priority: "medium",
      priorityName: "Medium",
      status: "To Do",
      statusCategory: "new",
      url: `https://${site}/browse/PROJ-104`,
      jira: {
        site, project: "PROJ", key: "PROJ-104", sprint: "Sprint 42", sprintState: "active",
        issueType: "Task", assignee: "me", assigneeName: "Alex Dev", reopened: false,
        lastOtherCommentAt: null, components: ["Billing API"], parentKey: null, points: 1,
        links: [{ type: "blocked_by", key: "PROJ-102", done: false }],
      },
      slack: null, linkedJiraKey: null, repoHint: "github.com/example/billing-api", notes: "", handled: false,
    },
    {
      id: "jira:PROJ-105",
      kind: "jira",
      title: "Refactor invoice CSV export streaming",
      priority: "medium",
      priorityName: "Medium",
      status: "To Do",
      statusCategory: "new",
      url: `https://${site}/browse/PROJ-105`,
      jira: {
        site, project: "PROJ", key: "PROJ-105", sprint: "Sprint 42", sprintState: "active",
        issueType: "Task", assignee: "me", assigneeName: "Alex Dev", reopened: false,
        lastOtherCommentAt: null, components: ["Billing API"], parentKey: null, points: 3, links: [],
      },
      slack: null, linkedJiraKey: null, repoHint: "github.com/example/billing-api", notes: "", handled: false,
    },
  ];

  const rawEvidence = {
    branches: [
      { repoRemote: "github.com/example/billing-api", path: "D:/MyProjects/billing-api-wt", branch: "agent/PROJ-101-fix-rounding", worktree: true },
      { repoRemote: "github.com/example/billing-api", path: "D:/MyProjects/billing-api-102", branch: "agent/PROJ-102-idempotency", worktree: true },
    ],
    agents: [
      { address: "t12", pane: "p12", space: "s1", spaceName: "billing-api", tabName: "PROJ-101", cwd: "D:/MyProjects/billing-api-wt", branch: "agent/PROJ-101-fix-rounding", title: "claude", status: "blocked" },
      { address: "t15", pane: "p15", space: "s2", spaceName: "billing-api", tabName: "PROJ-102", cwd: "D:/MyProjects/billing-api-102", branch: "agent/PROJ-102-idempotency", title: "codex", status: "done" },
    ],
    prs: [
      { number: 42, title: "PROJ-102: Add idempotency key header", url: "https://github.com/example/billing-api/pull/42", headRefName: "agent/PROJ-102-idempotency", isDraft: false, reviewDecision: "CHANGES_REQUESTED", mergeable: "MERGEABLE", state: "OPEN" },
    ],
    commits: [
      { repoRemote: "github.com/example/billing-api", branch: "agent/PROJ-101-fix-rounding", hash: "abc12345", subject: "PROJ-101: add failing rounding test" },
      { repoRemote: "github.com/example/billing-api", branch: "agent/PROJ-102-idempotency", hash: "def67890", subject: "PROJ-102: implement idempotency store" },
    ],
  };

  const slackMention = slackMessageToWorkItem({
    teamId: "TEXAMPLE",
    channelId: "C01BILL",
    channelName: "#billing-alerts",
    ts: String(Math.floor(Date.now() / 1000) - 900),
    threadTs: String(Math.floor(Date.now() / 1000) - 1800),
    latestTs: String(Math.floor(Date.now() / 1000) - 900),
    permalink: "https://example.slack.com/archives/C01BILL/p1735390000",
    signal: "mention",
    author: "Sam Ops",
    authorId: "U02SAM",
    preview: "Can we verify if PROJ-101 covers split tax refunds before Friday's deploy?",
  }, "example");
  const slackDm = slackMessageToWorkItem({
    teamId: "TEXAMPLE",
    channelId: "D02JAMIE",
    channelName: "DM · Jamie PM",
    ts: String(Math.floor(Date.now() / 1000) - 2400),
    threadTs: null,
    latestTs: String(Math.floor(Date.now() / 1000) - 2400),
    permalink: "",
    signal: "dm",
    author: "Jamie PM",
    authorId: "U03JAMIE",
    preview: "Hey — can you take a quick look at the webhook retry copy before QA?",
  }, "example");
  slackDm.linkedJiraKey = "PROJ-103";

  const adhocItem = {
    ...createAdhocWorkItem({
      title: "Review Q1 API rate-limit proposal",
      priority: "medium",
      notes: "Follow-up from architecture sync; summarize tradeoffs for the team.",
      repoHint: "github.com/example/billing-api",
      scheduled: false,
    }),
    id: "adhoc:demo-rate-limit",
  };

  const allItems = [...workItems, slackMention, slackDm, adhocItem];
  const scopes = parseScopes("search:read,im:read,im:history,channels:history,users:read,chat:write");
  const slackAuth = {
    ok: true,
    workspace: "example",
    userId: "U01ALEX",
    user: "alex",
    teamId: "TEXAMPLE",
    team: "Example Corp",
    tokenType: "user",
    scopes: [...scopes],
    capabilities: capabilitiesOf(scopes, "user"),
    missingHints: capabilitiesOf(scopes, "user").missingHints,
  };

  const mapping = resolveProjectStatusMapping("PROJ");
  const evidenceMap = correlateEvidence(allItems, rawEvidence);
  const driftMap = new Map();
  for (const wi of allItems) {
    const d = detectDrift(wi, evidenceMap.get(wi.id), mapping);
    if (d) driftMap.set(wi.id, d);
  }
  const repoCatalog = [
    {
      localPath: "D:/MyProjects/billing-api",
      repoRemote: "github.com/example/billing-api",
      name: "billing-api",
      osRequirement: "any",
      stack: ".NET",
      machinePaths: { local: "D:/MyProjects/billing-api", "linux-dev": "/home/alex/projects/billing-api" },
    },
    {
      localPath: "D:/MyProjects/pos-client",
      repoRemote: "github.com/example/pos-client",
      name: "pos-client",
      osRequirement: "windows",
      stack: "Delphi",
      machinePaths: { local: "D:/MyProjects/pos-client" },
    },
  ];

  const machines = [
    {
      id: "local",
      name: "local",
      label: "This machine",
      os: "windows",
      online: true,
      excluded: false,
      workingAgents: 1,
      totalAgents: 2,
      limit: 4,
      repos: repoCatalog,
    },
    {
      id: "linux-dev",
      name: "linux-dev",
      label: "linux-dev",
      os: "linux",
      online: true,
      excluded: false,
      workingAgents: 0,
      totalAgents: 1,
      limit: 3,
      repos: [{ localPath: "/home/alex/projects/billing-api", name: "billing-api", repoRemote: "github.com/example/billing-api" }],
    },
    {
      id: "mac-mini",
      name: "mac-mini",
      label: "mac-mini",
      os: "macos",
      online: false,
      excluded: false,
      workingAgents: 0,
      totalAgents: 0,
      limit: 2,
      repos: [],
    },
    {
      id: "prod-box",
      name: "prod-box",
      label: "prod-box",
      os: "linux",
      online: true,
      excluded: true,
      workingAgents: 0,
      totalAgents: 0,
      limit: 1,
      repos: [],
    },
  ];

  let plan = buildDeterministicPlan(allItems, evidenceMap, null, {
    project: "PROJ",
    title: "PROJ — Sprint 42 (Demo)",
    defaultMode: "sdd-flow",
    waveGateDefault: false,
  });
  plan = assignSuggestedMachines(plan, { machines, repoCatalog, evidenceMap });
  // Pin one step, add sample AI rationale + handoff note, and enable Wave 1 gate to illustrate features visually.
  if (plan.waves[0]?.tracks[0]) {
    plan.waves[0].tracks[0].rationale = "Reopened billing fix isolated in its own worktree; blocks QA sign-off.";
    plan.waves[0].tracks[0].handoffNotes = "Failing rounding test reproduced; adjust split-tax floor before pushing.";
    if (plan.waves[0].tracks[0].steps[0]) plan.waves[0].tracks[0].steps[0].pinned = true;
  }
  if (plan.waves[0]) plan.waves[0].gate = { pauseAfter: true, approved: false };
  plan.strategyMode = "fast";
  plan.updatedByMachine = "desktop-work";
  plan.pausedAt = "2026-12-28T13:45:00Z";
  const needsYou = buildNeedsYou(allItems, evidenceMap, driftMap, plan);

  return {
    project: { site, key: "PROJ", filter: "", source: "demo" },
    sprintLabel: "Sprint 42",
    workItems: allItems,
    slackAuth,
    evidenceMap,
    driftMap,
    plan,
    needsYou,
    mapping,
    repoCatalog,
    machines,
  };
}

/** Sample handover pre-flight entries for `herdr-app do sprint-pilot.handover-demo`. */
export function demoHandoverEntries(plan) {
  const first = plan?.waves?.[0]?.tracks?.[0];
  const second = plan?.waves?.[0]?.tracks?.[1];
  const entries = [];
  if (first) {
    entries.push({
      trackId: first.id,
      trackName: first.name,
      waveName: plan.waves[0].name,
      repoRemote: first.repoRemote,
      branch: first.branch,
      worktreePath: "D:/MyProjects/billing-api-wt",
      dirtyCount: 2,
      aheadCount: 1,
      hasUpstream: true,
      handoffNotes: first.handoffNotes || "",
      status: { state: "dirty", label: "2 dirty", needsCommit: true, needsPush: true, ready: false },
    });
  }
  if (second) {
    entries.push({
      trackId: second.id,
      trackName: second.name,
      waveName: plan.waves[0].name,
      repoRemote: second.repoRemote,
      branch: second.branch,
      worktreePath: "D:/MyProjects/web-app-wt",
      dirtyCount: 0,
      aheadCount: 0,
      hasUpstream: true,
      handoffNotes: "",
      status: { state: "ready", label: "Clean & pushed", needsCommit: false, needsPush: false, ready: true },
    });
  }
  return entries;
}
