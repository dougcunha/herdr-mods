import test from "node:test";
import assert from "node:assert/strict";
import {
  extractIssueKeys,
  normalizeRemote,
  parseJiraTomlComponents,
  resolveRepoForComponents,
  resolveProjectStatusMapping,
  priorityRank,
  issueToWorkItem,
} from "../mods/sprint-pilot/model.js";

test("extractIssueKeys returns unique uppercase Jira keys in order", () => {
  assert.deepEqual(
    extractIssueKeys("agent/PROJ-12-fix and PROJ-12 plus WIN_2-999"),
    ["PROJ-12", "WIN_2-999"],
  );
  assert.deepEqual(extractIssueKeys("no ticket here"), []);
  assert.deepEqual(extractIssueKeys(""), []);
});

test("normalizeRemote normalizes SSH, HTTPS, and trailing .git", () => {
  assert.equal(normalizeRemote("git@github.com:Example/Billing-API.git"), "github.com/example/billing-api");
  assert.equal(normalizeRemote("https://github.com/Example/Billing-API.git/"), "github.com/example/billing-api");
  assert.equal(normalizeRemote("ssh://git@gitlab.com/team/service.git"), "gitlab.com/team/service");
  assert.equal(normalizeRemote(""), "");
});

test("parseJiraTomlComponents reads top-level and per-project components", () => {
  const toml = `
    components = "Shared Core, API"

    [[project]]
    site = "example.atlassian.net"
    key = "PROJ"
    components = ["Billing API", "Payments"]

    [[project]]
    site = "example.atlassian.net"
    key = "OPS"
  `;
  const parsed = parseJiraTomlComponents(toml);
  assert.deepEqual(parsed.top, ["Shared Core", "API"]);
  assert.deepEqual(parsed.byKey.get("PROJ"), ["Billing API", "Payments"]);
  assert.equal(parsed.byKey.has("OPS"), false);
});

test("resolveRepoForComponents prefers project components over top-level and folder name", () => {
  const catalog = [
    {
      name: "billing-api",
      repoRemote: "github.com/example/billing-api",
      localPath: "D:/MyProjects/billing-api",
      componentsFile: { top: ["Generic"], byKey: new Map([["PROJ", ["Payments"]]]) },
    },
    {
      name: "generic-service",
      repoRemote: "github.com/example/generic-service",
      localPath: "D:/MyProjects/generic-service",
      componentsFile: { top: ["Payments"], byKey: new Map() },
    },
  ];
  const hit = resolveRepoForComponents(["payments"], "PROJ", catalog);
  assert.equal(hit?.repoRemote, "github.com/example/billing-api");

  const folderHit = resolveRepoForComponents(["generic-service"], "OTHER", catalog);
  assert.equal(folderHit?.repoRemote, "github.com/example/generic-service");

  assert.equal(resolveRepoForComponents(["unknown"], "PROJ", catalog), null);
});

test("resolveProjectStatusMapping applies per-project JSON over globals and defaults", () => {
  const m = resolveProjectStatusMapping("PROJ", {
    rawJson: JSON.stringify({ PROJ: { started: "Doing", readyForTest: "QA Ready" } }),
    startedStatus: "Em andamento",
    readyStatus: "Ready to Review",
  });
  assert.equal(m.started, "Doing");
  assert.equal(m.readyForTest, "QA Ready");
  assert.ok(m.startedCandidates.includes("In Progress"));
  assert.ok(m.readyCandidates.includes("Ready to Test"));

  const fallback = resolveProjectStatusMapping("OTHER", { startedStatus: "Em andamento" });
  assert.equal(fallback.started, "Em andamento");
  assert.equal(fallback.readyForTest, "Ready to Test");
});

test("priorityRank orders urgencies consistently", () => {
  assert.ok(priorityRank("Highest") < priorityRank("High"));
  assert.ok(priorityRank("High") < priorityRank("Medium"));
  assert.ok(priorityRank("Medium") < priorityRank("Low"));
  assert.ok(priorityRank("Low") < priorityRank("Lowest"));
});

test("issueToWorkItem maps Jira REST issue to canonical WorkItem", () => {
  const raw = {
    key: "PROJ-42",
    fields: {
      summary: "Fix invoice rounding",
      priority: { name: "High" },
      status: { name: "To Do", statusCategory: { key: "new" } },
      issuetype: { name: "Bug" },
      assignee: { accountId: "acc-1", displayName: "Alex" },
      components: [{ name: "Billing API" }],
      parent: { key: "PROJ-10" },
      issuelinks: [
        { type: { inward: "is blocked by", outward: "blocks" }, inwardIssue: { key: "PROJ-41", fields: { status: { statusCategory: { key: "indeterminate" } } } } },
      ],
    },
  };
  const wi = issueToWorkItem(raw, "example.atlassian.net", {
    reopened: true,
    lastOtherComment: { at: "2026-12-28T10:00:00Z", author: "QA", snippet: "Still failing" },
    repoHint: "github.com/example/billing-api",
    sprintName: "Sprint 42",
    sprintState: "active",
    points: 3,
  });
  assert.equal(wi.id, "jira:PROJ-42");
  assert.equal(wi.kind, "jira");
  assert.equal(wi.priority, "high");
  assert.equal(wi.jira.reopened, true);
  assert.equal(wi.jira.points, 3);
  assert.equal(wi.jira.links[0].type, "blocked_by");
  assert.equal(wi.jira.links[0].key, "PROJ-41");
  assert.equal(wi.repoHint, "github.com/example/billing-api");
});
