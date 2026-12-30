// node --test mods-hub-app/tests/channel.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CHANNEL, REPO, normalizeChannel, rawBase, sourceUrl, notesUrl, readmeUrl,
  repoUrlForChannel, stateMatchesChannel, isUpdateAvailable, buildUpdateTask,
} from "../mods/mods-hub/channel.js";

test("normalizeChannel defaults to main and accepts beta", () => {
  assert.equal(normalizeChannel("beta"), "beta");
  assert.equal(normalizeChannel("main"), "main");
  assert.equal(normalizeChannel(undefined), DEFAULT_CHANNEL);
  assert.equal(normalizeChannel(null), DEFAULT_CHANNEL);
  assert.equal(normalizeChannel("nightly"), DEFAULT_CHANNEL);
  assert.equal(normalizeChannel(""), DEFAULT_CHANNEL);
});

test("raw URL helpers point to the selected branch", () => {
  assert.equal(rawBase(), "https://raw.githubusercontent.com/dougcunha/herdr-mods/main");
  assert.equal(rawBase("beta"), "https://raw.githubusercontent.com/dougcunha/herdr-mods/beta");
  assert.equal(sourceUrl("main"), "https://raw.githubusercontent.com/dougcunha/herdr-mods/main/SETUP-PROMPT.md");
  assert.equal(sourceUrl("beta"), "https://raw.githubusercontent.com/dougcunha/herdr-mods/beta/SETUP-PROMPT.md");
  assert.equal(notesUrl(299, "main"), "https://raw.githubusercontent.com/dougcunha/herdr-mods/main/whats-new/299.md");
  assert.equal(notesUrl(300, "beta"), "https://raw.githubusercontent.com/dougcunha/herdr-mods/beta/whats-new/300.md");
  assert.equal(readmeUrl("sprint-pilot-app", "beta"), "https://raw.githubusercontent.com/dougcunha/herdr-mods/beta/sprint-pilot-app/README.md");
});

test("repoUrlForChannel rewrites only kit /tree/main URLs on beta", () => {
  assert.equal(
    repoUrlForChannel(`${REPO}/tree/main/mods-hub-app`, "main"),
    `${REPO}/tree/main/mods-hub-app`,
  );
  assert.equal(
    repoUrlForChannel(`${REPO}/tree/main/sprint-pilot-app`, "beta"),
    `${REPO}/tree/beta/sprint-pilot-app`,
  );
  assert.equal(
    repoUrlForChannel(`${REPO}/tree/main`, "beta"),
    `${REPO}/tree/beta`,
  );
  // Third-party repository URL stays untouched.
  const third = "https://github.com/kissmikijr/herdr-markdown-reader/tree/main/mods/markdown-reader";
  assert.equal(repoUrlForChannel(third, "beta"), third);
  assert.equal(repoUrlForChannel(null, "beta"), null);
});

test("stateMatchesChannel treats legacy state without channel as main", () => {
  assert.equal(stateMatchesChannel({}, "main"), true);
  assert.equal(stateMatchesChannel({ remote: "1.0.0" }, "main"), true);
  assert.equal(stateMatchesChannel({ remote: "1.0.0" }, "beta"), false);
  assert.equal(stateMatchesChannel({ channel: "beta", remote: "1.1.0-beta.1" }, "beta"), true);
  assert.equal(stateMatchesChannel({ channel: "beta", remote: "1.1.0-beta.1" }, "main"), false);
});

test("isUpdateAvailable checks channel match, version, and skipped", () => {
  assert.equal(isUpdateAvailable({ remote: "1.0.0" }, 298, "main"), true);
  assert.equal(isUpdateAvailable({ remote: "1.0.0" }, 298, "beta"), false);
  assert.equal(isUpdateAvailable({ channel: "beta", remote: "1.1.0-beta.1" }, "1.0.0", "beta"), true);
  assert.equal(isUpdateAvailable({ channel: "beta", remote: "1.1.0-beta.1", skipped: "1.1.0-beta.1" }, "1.0.0", "beta"), false);
  assert.equal(isUpdateAvailable({ channel: "beta", remote: "1.1.0-beta.1" }, "1.1.0-beta.1", "beta"), false);
  assert.equal(isUpdateAvailable({ channel: "main", remote: "1.0.0" }, "1.1.0-beta.1", "main"), false);
});

test("buildUpdateTask includes branch instructions for main, beta, and third-party mods", () => {
  const mainTask = buildUpdateTask({ path: "p.md", version: 299, channel: "main" });
  assert.match(mainTask, /branch "main"/);
  assert.doesNotMatch(mainTask, /git clone -b/);

  const betaTask = buildUpdateTask({ path: "p.md", version: 300, channel: "beta" });
  assert.match(betaTask, /branch "beta"/);
  assert.match(betaTask, /git clone -b beta/);

  const thirdTask = buildUpdateTask({ path: "p.md", version: 300, channel: "beta", third: "insights" });
  assert.match(thirdTask, /branch "beta"/);
  assert.match(thirdTask, /Update a third-party mod/);
  assert.match(thirdTask, /"insights"/);
});
