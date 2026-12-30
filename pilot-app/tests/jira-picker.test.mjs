import test from "node:test";
import assert from "node:assert/strict";
import {
  extractJiraTargets, buildJiraSearchJql, adfToText, normalizeJiraPickerIssue, filterJiraIssues, buildIssueDetailDialogProps,
} from "../mods/pilot/jira-picker-model.js";

test("extractJiraTargets deduplicates defaultJira, spaceLinks, and jiraSites", () => {
  const targets = extractJiraTargets({
    defaultJira: { site: "Acme.Atlassian.Net", project: "win", filter: "sprint in openSprints()" },
    spaceLinks: {
      s1: { jira: { site: "acme.atlassian.net", project: "WIN" } },
      s2: { jira: { site: "acme.atlassian.net", project: "OPS" } },
    },
    jiraSites: ["acme.atlassian.net", "other.atlassian.net"],
  });
  assert.equal(targets.length, 4);
  assert.equal(targets[0].site, "acme.atlassian.net");
  assert.equal(targets[0].project, "WIN");
  assert.match(targets[0].label, /default/);
  assert.equal(targets[1].project, "OPS");
  assert.equal(targets[2].project, "");
  assert.equal(targets[3].site, "other.atlassian.net");
});

test("buildJiraSearchJql handles exact key, bare digits, text search, filter, and default", () => {
  assert.equal(buildJiraSearchJql({ project: "WIN", query: "win-3730" }), 'key = "WIN-3730"');
  assert.equal(buildJiraSearchJql({ project: "WIN", query: "3730" }), 'key = "WIN-3730"');
  assert.equal(buildJiraSearchJql({ project: "WIN", query: "dashboard" }), 'project = "WIN" AND text ~ "dashboard" ORDER BY updated DESC');
  assert.equal(buildJiraSearchJql({ project: "WIN", filter: "sprint in openSprints()" }), 'project = "WIN" AND (sprint in openSprints()) ORDER BY updated DESC');
  assert.equal(buildJiraSearchJql({ project: "WIN", filter: "status = Open ORDER BY created DESC" }), 'project = "WIN" AND (status = Open ORDER BY created DESC)');
  assert.equal(buildJiraSearchJql({ project: "WIN" }), 'project = "WIN" AND statusCategory != Done ORDER BY updated DESC');
  assert.equal(buildJiraSearchJql({}), "statusCategory != Done ORDER BY updated DESC");
});

test("adfToText, normalizeJiraPickerIssue, and filterJiraIssues", () => {
  const adf = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Hello " }, { type: "mention", attrs: { text: "@QA" } }] },
      { type: "paragraph", content: [{ type: "text", text: "Line 2" }, { type: "hardBreak" }, { type: "text", text: "Line 3" }] },
    ],
  };
  assert.equal(adfToText(adf), "Hello @QA\nLine 2\nLine 3");
  assert.equal(adfToText("plain description"), "plain description");

  const norm = normalizeJiraPickerIssue({
    key: "WIN-3730",
    fields: {
      summary: "[DConnect] Fix dashboard permissions",
      status: { name: "Ready to test" },
      issuetype: { name: "Improvement" },
      priority: { name: "P3" },
      components: [{ name: "DConnect" }],
      labels: ["perms"],
      assignee: { displayName: "Douglas Cunha" },
      description: adf,
    },
  }, "Colibri.Atlassian.Net");

  assert.equal(norm.source, "jira");
  assert.equal(norm.site, "colibri.atlassian.net");
  assert.equal(norm.dedupeKey, "jira:colibri.atlassian.net:WIN-3730");
  assert.equal(norm.url, "https://colibri.atlassian.net/browse/WIN-3730");
  assert.deepEqual(norm.components, ["DConnect"]);
  assert.equal(norm.assignee, "Douglas Cunha");
  assert.match(norm.description, /Hello @QA/);

  assert.equal(filterJiraIssues([norm], "3730").length, 1);
  assert.equal(filterJiraIssues([norm], "dconnect").length, 1);
  assert.equal(filterJiraIssues([norm], "ready to test").length, 1);
  assert.equal(filterJiraIssues([norm], "nonexistent").length, 0);
});

test("buildIssueDetailDialogProps resolves site from meta, url, or default and rejects non-Jira", () => {
  const t1 = {
    source: "jira",
    key: "WIN-100",
    title: "Meta site task",
    repoPath: "D:/Projetos/dconnect",
    machine: "local",
    issueMeta: { site: "Colibri.Atlassian.Net", status: "Ready to start", issueType: "Bug", priority: "P2", labels: ["api"] },
  };
  const t2 = {
    source: "jira",
    key: "WIN-101",
    title: "URL site task",
    url: "https://acme.atlassian.net/browse/WIN-101",
    repoPath: "/work/app",
    machine: "linux-dev",
    issueMeta: { site: "" },
  };
  const t3 = { source: "jira", key: "WIN-102", title: "Default site task", issueMeta: { site: "" } };
  const tManual = { source: "manual", key: "", title: "Manual task" };
  const batch = { tasks: [t1, t2, t3, tManual] };

  const p1 = buildIssueDetailDialogProps(batch, t1);
  assert.equal(p1.dialog, "page");
  assert.equal(p1.from, "pilot");
  assert.equal(p1.key, "WIN-100");
  assert.equal(p1.list.length, 2);
  assert.deepEqual(p1.repo, { main: "D:/Projetos/dconnect", cwd: "D:/Projetos/dconnect", on: null });

  const p2 = buildIssueDetailDialogProps(batch, t2);
  assert.equal(p2.list.find((x) => x.key === "WIN-101").site, "acme.atlassian.net");
  assert.deepEqual(p2.repo, { main: "/work/app", cwd: "/work/app", on: "linux-dev" });

  const p3 = buildIssueDetailDialogProps(batch, t3, { defaultSite: "fallback.atlassian.net" });
  assert.equal(p3.list.find((x) => x.key === "WIN-102").site, "fallback.atlassian.net");

  assert.equal(buildIssueDetailDialogProps(batch, t3), null);
  assert.equal(buildIssueDetailDialogProps(batch, tManual), null);
});
