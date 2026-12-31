import test from "node:test";
import assert from "node:assert/strict";
import { matchesPeople, peopleOptions, peopleLabel, testerFields, testerPeople, testers, testersInTest } from "../mods/issues/people-filter.js";

const matchesAssignee = (assignee, me, selection) => matchesPeople({ assignee }, me, { assignee: selection });

const users = [null, { accountId: "a", displayName: "Alex" }, { accountId: "b", displayName: "Alex" }];
test("Jira assignee presets separate other people from unassigned issues", () => {
  for (const [mode, index] of [["none", 0], ["mine", 1], ["others", 2]]) {
    assert.deepEqual(users.filter(user => matchesAssignee(user, "a", { mode })), [users[index]]);
  }
  assert.ok(users.every(user => matchesAssignee(user, "a", null)));
  assert.equal(matchesAssignee(users[2], null, { mode: "others" }), false);
});

test("people use account IDs, support multiple choices and retain missing selections", () => {
  const issues = users.map(assignee => ({ fields: { assignee } }));
  const people = peopleOptions([...issues, { ...issues[1], parentOnly: true }], "assignee", [{ id: "c", name: "Chris" }]);
  assert.deepEqual(people.map(p => [p.id, p.note]), [["a", "1"], ["b", "1"], ["c", "0"]]);
  const selection = { mode: "people", people: people.slice(0, 1) };
  assert.equal(peopleLabel("assignee", selection), "Assignee · Alex");
  assert.equal(matchesAssignee(users[2], "a", selection), false);
  selection.people.push(people[1]);
  assert.deepEqual(users.filter(user => matchesAssignee(user, "a", selection)), users.slice(1));
});

test("Jira discovers tester fields by site and combines single and multiple users", () => {
  const ids = testerFields([{ id: "x", name: " Tested By " }, { id: "y", name: "tested by" }, { id: "z", name: "Tester notes" }]);
  assert.deepEqual(ids, ["x", "y"]);
  const testedBy = testers({ x: users[1], y: users.slice(1) }, ids);
  const fields = { assignee: users[2], reporter: users[1], testedBy };
  assert.deepEqual(peopleOptions([{ fields }], "testedBy", []).map(p => p.note), ["1", "1"]);
  const filters = { assignee: { mode: "others" }, reporter: { mode: "mine" }, testedBy: { mode: "mine" } };
  assert.ok(matchesPeople(fields, "a", filters));
  assert.equal(matchesPeople({ ...fields, reporter: users[2] }, "a", filters), false);
  filters.testedBy = { mode: "others" };
  assert.equal(matchesPeople(fields, "a", filters), false);
  assert.ok(matchesPeople({ ...fields, testedBy: [users[2]] }, "a", filters));
  filters.testedBy = { mode: "none" };
  assert.ok(matchesPeople({ ...fields, testedBy: testers({ x: null }, ids) }, "a", filters));
  filters.testedBy = { mode: "people", people: [{ id: "b" }] };
  assert.ok(matchesPeople(fields, "a", filters));
});

test("issue details retain each tester's avatar and support missing pictures", () => {
  const alex = { ...users[1], avatarUrls: { "48x48": "alex.png" } };
  const sam = { accountId: "s", displayName: "Sam" };
  assert.deepEqual(testerPeople({ x: alex, y: [alex, sam] }, ["x", "y"]), [
    { name: "Alex", id: "a", url: "alex.png" },
    { name: "Sam", id: "s", url: "" },
  ]);
  assert.deepEqual(testerPeople({ x: null }, ["x"]), []);
});

test("a list row shows the testers, with their pictures, only in test", () => {
  const user = { accountId: "1", displayName: "Sam Park", avatarUrls: { "48x48": "https://a.atl-paas.net/sam" } };
  const testedBy = testers({ cf: user }, ["cf"]);
  assert.equal(testedBy[0].pic, user.avatarUrls["48x48"]);
  assert.deepEqual(testersInTest({ status: { name: "In Test" }, testedBy }), testedBy);
  assert.deepEqual(testersInTest({ status: { name: "In Progress" }, testedBy }), []);
  assert.deepEqual(testersInTest({ status: { name: "In test" } }), []);
});
