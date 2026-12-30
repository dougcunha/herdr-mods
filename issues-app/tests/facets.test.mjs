import test from "node:test";
import assert from "node:assert/strict";
import { matchesFacets, optionsFor, releaseFields } from "../mods/issues/facets.js";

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

test("release fields are identified by name without matching unrelated fields", () => {
  const fields = ["Release Title", "Release Notes", "release_notes", "ReleaseNote", "Release date", "Internal release notes"]
    .map((name, i) => ({ name, id: "customfield_" + i }));
  assert.deepEqual(releaseFields(fields), fields.slice(0, 4));
  assert.deepEqual(releaseFields([]), []);
});
