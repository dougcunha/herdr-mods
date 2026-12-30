// node --test mods-hub-app/tests/version.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions, isBetaVersion, noteVersions, readVersionLine } from "../mods/mods-hub/version.js";
import { canReturnToStable, isUpdateAvailable, stateMatchesChannel } from "../mods/mods-hub/channel.js";

test("versions sort from the old numbers to the next stable version", () => {
  const sorted = [0, "300", "1.0.0", "1.0.1", "1.0.10", "311", "1.1.0-beta.1", "1.1.0-beta.2", "1.1.0-beta.10", "1.1.0", "1.1.1", "2.0.0"];
  assert.deepEqual([...sorted].reverse().sort(compareVersions), sorted);
  assert.equal(isBetaVersion("1.1.0-beta.1"), true);
  assert.equal(isBetaVersion("1.1.0"), false);
  assert.equal(isBetaVersion("300"), false);
});

test("readVersionLine reads only the new line", () => {
  assert.equal(readVersionLine("<!-- herdr-mods-setup-version: 312 -->\n<!-- herdr-mods-version: 1.1.0-beta.2 -->\n"), "1.1.0-beta.2");
  assert.equal(readVersionLine("<!-- herdr-mods-setup-version: 312 -->\n"), null);
  assert.equal(readVersionLine("<!-- herdr-mods-version: 312 -->\n"), null);
});

test("noteVersions shows the versions after the installed one, without the betas of a stable version", () => {
  const index = ["1.0.0", "1.0.1", "1.1.0-beta.1", "1.1.0-beta.2", "1.1.0", "1.2.0-beta.1"];
  assert.deepEqual(noteVersions("1.0.0", "1.1.0", index), ["1.1.0", "1.0.1"]);
  assert.deepEqual(noteVersions("1.1.0-beta.1", "1.1.0", index), ["1.1.0"]);
  assert.deepEqual(noteVersions("1.1.0-beta.1", "1.2.0-beta.1", index), ["1.2.0-beta.1", "1.1.0"]);
  assert.deepEqual(noteVersions("1.1.0-beta.1", "1.1.0-beta.2", index), ["1.1.0-beta.2"]);
  assert.deepEqual(noteVersions("1.1.0", "1.1.0", index), ["1.1.0"]);
  assert.deepEqual(noteVersions("300", "1.0.0", []), ["1.0.0"]);
  assert.deepEqual(noteVersions("300", null, index), []);
});

test("a hotfix reaches the stable channel, and a beta user can return to it", () => {
  assert.equal(isUpdateAvailable({ channel: "main", remote: "1.0.1" }, "1.0.0", "main"), true);
  assert.equal(isUpdateAvailable({ channel: "main", remote: "1.0.1" }, "1.1.0-beta.3", "main"), false);
  assert.equal(canReturnToStable("1.0.1", "1.1.0-beta.3", "main"), true);
  assert.equal(canReturnToStable("1.0.0", "311", "main"), true);
  assert.equal(canReturnToStable("1.1.0", "1.1.0-beta.3", "main"), false);
  assert.equal(canReturnToStable("1.0.1", "1.1.0-beta.3", "beta"), false);
  assert.equal(canReturnToStable("1.0.0", "1.0.1", "main"), false);
  assert.equal(canReturnToStable(null, "1.1.0-beta.3", "main"), false);
});

test("the state of a mods-hub before 1.0.0 is not used", () => {
  assert.equal(stateMatchesChannel({ channel: "main", remote: 300 }, "main"), false);
});
