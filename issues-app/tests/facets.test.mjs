import test from "node:test";
import assert from "node:assert/strict";
import { facetValue, matchesFacets, optionsFor, releaseFields, savedFacet } from "../mods/issues/facets.js";

const issue = { fields: { components: ["Web", "API"], fixVersions: ["2.1", "2.2"] } };

test("each active filter matches at least one selected value", () => {
  assert.ok(matchesFacets(issue, { components: ["Mobile", "API"], fixVersions: ["2.2", "3"] }));
  assert.equal(matchesFacets(issue, { components: ["Mobile"], fixVersions: ["2.2"] }), false);
  assert.equal(matchesFacets(issue, { components: ["API"], fixVersions: ["3"] }), false);
  assert.ok(matchesFacets({ fields: {} }, { components: [], fixVersions: [] }));
  assert.equal(matchesFacets({ fields: {} }, { components: ["Web"] }), false);
});

test("counts skip context parents, count issues once and retain stale selections", () => {
  const issues = [issue, { ...issue, parentOnly: true }, { fields: { components: ["API", "API"] } }];
  assert.deepEqual(optionsFor(issues, "components", ["Mobile"]), [
    { id: "API", name: "API", note: "2" },
    { id: "Mobile", name: "Mobile", note: "0" },
    { id: "Web", name: "Web", note: "1" },
  ]);
});

test("the status filter reads the name of the status object", () => {
  const status = (name) => ({ fields: { status: { name, statusCategory: { key: "indeterminate" } }, components: ["Web"] } });
  const issues = [status("In Progress"), status("Open"), { ...status("Open"), parentOnly: true }, { fields: {} }];
  assert.ok(matchesFacets(issues[0], { status: ["Open", "In Progress"], components: ["Web"] }));
  assert.equal(matchesFacets(issues[0], { status: ["Open"] }), false);
  assert.equal(matchesFacets(issues[0], { status: ["In Progress"], components: ["API"] }), false);
  assert.equal(matchesFacets(issues[3], { status: ["Open"] }), false);
  assert.deepEqual(optionsFor(issues, "status", ["Blocked"]), [
    { id: "Blocked", name: "Blocked", note: "0" },
    { id: "In Progress", name: "In Progress", note: "1" },
    { id: "Open", name: "Open", note: "1" },
  ]);
});

test("an inverted filter hides the selected values and survives a save", () => {
  const open = { fields: { status: { name: "Open" } } };
  assert.equal(matchesFacets(open, { status: ["Open"] }, { status: true }), false);
  assert.ok(matchesFacets(open, { status: ["Blocked"] }, { status: true }));
  assert.ok(matchesFacets({ fields: {} }, { status: ["Open"] }, { status: true }));
  assert.ok(matchesFacets(open, { status: [] }, { status: true }));
  assert.deepEqual(savedFacet(facetValue(["Open"], true)), { names: ["Open"], exclude: true });
  assert.deepEqual(savedFacet(facetValue(["Open"], false)), { names: ["Open"], exclude: false });
  assert.deepEqual(savedFacet(facetValue([], true)), { names: [], exclude: false });
});

test("release fields are identified by name without matching unrelated fields", () => {
  const fields = ["Release Title", "Release Notes", "release_notes", "ReleaseNote", "Release date", "Internal release notes"]
    .map((name, i) => ({ name, id: "customfield_" + i }));
  assert.deepEqual(releaseFields(fields), fields.slice(0, 4));
  assert.deepEqual(releaseFields([]), []);
});
