import test from "node:test";
import assert from "node:assert/strict";
import { matchSpace, slimActionIssue } from "../mods/issues/checklist-model.js";

test("checklist actions use only a space that works in the repository of the task now", () => {
  const spaces = [
    { id: "a", folder: "D:/r", tabs: [{ id: "1" }] },
    { id: "b", folder: "D:/other", tabs: [{ id: "2" }] },
    { id: "c", folder: "/x", machine: "linux", tabs: [{ id: "3" }] },
  ];
  const panes = [{ tab: "1", cwd: "D:/elsewhere" }, { tab: "2", cwd: "D:\\r\\" }, { tab: "3", cwd: "/x" }];
  assert.equal(matchSpace(spaces, panes, "d:/r").id, "b");
  assert.equal(matchSpace(spaces, panes, "/x"), null);
  assert.equal(matchSpace(spaces, panes, "/x", "linux").id, "c");
});

test("checklist builds the issue that an action reads", () => {
  const { issue, slimPage } = slimActionIssue("x.atlassian.net", "A-1", { fields: { summary: "S", description: null } }, () => "");
  assert.equal(issue.url, "https://x.atlassian.net/browse/A-1");
  assert.equal(slimPage.fields.description, "(no description)");
});
