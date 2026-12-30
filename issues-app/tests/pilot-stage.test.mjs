import test from "node:test";
import assert from "node:assert/strict";
import {
  isPilotEnabled, pilotDedupeKey, isIssueInPilot,
  normalizeStagingIssue, stageIssuesToInbox, formatStageToast,
} from "../mods/issues/pilot-stage.js";

test("pilot staging normalizes Jira and GitHub issues and checks active badge", () => {
  assert.equal(isPilotEnabled([]), true);
  assert.equal(isPilotEnabled(["pilot"]), false);

  const jira = normalizeStagingIssue(
    { key: "WIN-123", site: "acme.atlassian.net", fields: { summary: "Fix bug", status: { name: "To Do" }, issuetype: { name: "Bug" }, priority: { name: "High" }, components: [{ name: "DConnect" }], labels: ["ui"] } },
    { isGithub: false, repoPath: "D:\\MyProjects\\web", repoRemote: "github.com/acme/web", description: "Steps" },
  );
  assert.equal(jira.source, "jira");
  assert.equal(jira.dedupeKey, "jira:acme.atlassian.net:WIN-123");
  assert.equal(jira.repoPath, "D:/MyProjects/web");
  assert.equal(jira.url, "https://acme.atlassian.net/browse/WIN-123");
  assert.deepEqual(jira.components, ["DConnect"]);

  const gh = normalizeStagingIssue(
    { key: "#42", repo: "acme/api", fields: { summary: "Add health endpoint", status: { name: "Open" } } },
    { isGithub: true, repoPath: "/work/api", machine: "linux-dev" },
  );
  assert.equal(gh.source, "github");
  assert.equal(gh.dedupeKey, "gh:acme/api:#42");
  assert.equal(gh.machine, "linux-dev");

  const active = [jira.dedupeKey, gh.dedupeKey];
  assert.equal(isIssueInPilot({ key: "WIN-123", site: "acme.atlassian.net" }, active), true);
  assert.equal(isIssueInPilot({ key: "WIN-999", site: "acme.atlassian.net" }, active), false);
  assert.equal(isIssueInPilot({ key: "#42", repo: "acme/api" }, [gh.dedupeKey]), true);
  assert.equal(pilotDedupeKey({ key: "#42", repo: "acme/api", repoRemote: "https://github.com/acme/api.git" }), "gh:acme/api:#42");
});

test("stageIssuesToInbox deduplicates against activeKeys and currentInbox and formats toast", () => {
  const a = normalizeStagingIssue({ key: "WIN-1", site: "s", fields: { summary: "One" } }, { isGithub: false });
  const b = normalizeStagingIssue({ key: "WIN-2", site: "s", fields: { summary: "Two" } }, { isGithub: false });
  const c = normalizeStagingIssue({ key: "WIN-3", site: "s", fields: { summary: "Three" } }, { isGithub: false });

  const r1 = stageIssuesToInbox({ selected: [a, b, c], currentInbox: [a], activeKeys: [b.dedupeKey] });
  assert.equal(r1.addedCount, 1);
  assert.equal(r1.skippedCount, 2);
  assert.equal(r1.nextInbox.length, 2);

  const t1 = formatStageToast(r1.addedCount, r1.skippedCount);
  assert.equal(t1.level, "success");
  assert.match(t1.title, /Added 1 issue/);
  assert.match(t1.body, /Skipped 2/);

  const tDup = formatStageToast(0, 2);
  assert.equal(tDup.level, "warning");
  assert.match(tDup.title, /Already in Pilot/);
});
