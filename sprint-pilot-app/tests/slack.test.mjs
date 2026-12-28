import test from "node:test";
import assert from "node:assert/strict";
import {
  parseScopes,
  detectTokenType,
  capabilitiesOf,
  slackTsMs,
  slackDeepLink,
  isUnansweredByMe,
  slackMessageToWorkItem,
  dedupeSlackItems,
  applyLocalSlackState,
  createAdhocWorkItem,
  computeStatusSummary,
} from "../mods/sprint-pilot/slack-model.js";
import { buildNeedsYou } from "../mods/sprint-pilot/drift.js";
import {
  buildDeterministicPlan,
  scheduleWorkItem,
  removeWorkItemFromPlan,
  setTrackRepo,
  buildStepPrompt,
  suggestBranchName,
} from "../mods/sprint-pilot/planner.js";

test("parseScopes and capabilitiesOf handle full user token, partial user token, and bot token", () => {
  assert.equal(detectTokenType("xoxp-1234567890-abcdef"), "user");
  assert.equal(detectTokenType("xoxb-1234567890-abcdef"), "bot");
  assert.equal(detectTokenType("other"), "unknown");

  const full = capabilitiesOf(parseScopes("search:read, im:read, im:history, stars:read, users:read, chat:write"), "user");
  assert.equal(full.mentions, true);
  assert.equal(full.dms, true);
  assert.equal(full.threads, true);
  assert.equal(full.saved, true);
  assert.equal(full.users, true);
  assert.equal(full.reply, true);
  assert.equal(full.isBotToken, false);
  assert.equal(full.missingHints.length, 0);

  const partial = capabilitiesOf(parseScopes("im:read, im:history"), "user");
  assert.equal(partial.mentions, false);
  assert.equal(partial.dms, true);
  assert.equal(partial.saved, false);
  assert.equal(partial.reply, false);
  assert.ok(partial.missingHints.length >= 3);

  const bot = capabilitiesOf(parseScopes("search:read, channels:history, users:read"), "bot");
  assert.equal(bot.isBotToken, true);
  assert.equal(bot.mentions, false);
  assert.equal(bot.threads, true);
  assert.ok(bot.missingHints.some((h) => h.includes("Bot token")));
});

test("slackDeepLink and slackTsMs format valid Slack references safely", () => {
  assert.equal(slackTsMs("1735390000.123400"), 1735390000123);
  assert.equal(slackTsMs("invalid"), 0);
  assert.equal(
    slackDeepLink("T123ABC", "C456DEF", "1735390000.123400"),
    "slack://channel?team=T123ABC&id=C456DEF&message=1735390000.123400",
  );
  assert.equal(slackDeepLink("bad/id", "C123", "123"), "");
});

test("isUnansweredByMe checks participation, ignores system subtypes, and clears when I reply last", () => {
  const msgs = [
    { user: "U1", text: "Need help?", ts: "100.0" },
    { user: "UME", text: "Looking now", ts: "200.0" },
    { user: "U1", text: "Any update?", ts: "300.0" },
    { user: "U1", subtype: "channel_join", text: "joined", ts: "400.0" },
  ];
  const r1 = isUnansweredByMe(msgs, "UME", { requireParticipation: true });
  assert.equal(r1.pending, true);
  assert.equal(r1.latest.ts, "300.0");

  const r2 = isUnansweredByMe([...msgs, { user: "UME", text: "Fixed!", ts: "500.0" }], "UME", { requireParticipation: true });
  assert.equal(r2.pending, false);

  const r3 = isUnansweredByMe([{ user: "U1", text: "Hi", ts: "100.0" }], "UME", { requireParticipation: true });
  assert.equal(r3.pending, false);

  const r4 = isUnansweredByMe([{ user: "U1", text: "DM!", ts: "100.0" }], "UME", { requireParticipation: false });
  assert.equal(r4.pending, true);
});

test("dedupeSlackItems keeps strongest signal and newest latestTs", () => {
  const a = slackMessageToWorkItem({ teamId: "T1", channelId: "C1", channelName: "#ops", ts: "100.0", threadTs: "90.0", latestTs: "100.0", signal: "saved", author: "Sam", preview: "First" }, "MyWS");
  const b = slackMessageToWorkItem({ teamId: "T1", channelId: "C1", channelName: "#ops", ts: "120.0", threadTs: "90.0", latestTs: "120.0", signal: "mention", author: "Sam", preview: "Second" }, "MyWS");
  const out = dedupeSlackItems([a, b]);
  assert.equal(out.length, 1);
  assert.equal(out[0].slack.signal, "mention");
  assert.equal(out[0].slack.latestTs, "120.0");
  assert.equal(out[0].title, "Second");
});

test("applyLocalSlackState honors snooze expiry and auto-reopens on newer reply", () => {
  const it = slackMessageToWorkItem({ teamId: "T1", channelId: "C1", channelName: "#dev", ts: "200.0", latestTs: "200.0", signal: "dm", author: "Jo", preview: "Ping" }, "ws");
  const now = Date.parse("2026-12-28T15:00:00Z");

  // Active snooze stays active; expired snooze clears.
  const active = applyLocalSlackState([it], { [it.id]: { snoozedUntil: "2026-12-28T16:00:00Z" } }, now);
  assert.equal(active[0].snoozedUntil, "2026-12-28T16:00:00Z");
  const expired = applyLocalSlackState([it], { [it.id]: { snoozedUntil: "2026-12-28T14:00:00Z" } }, now);
  assert.equal(expired[0].snoozedUntil, null);

  // Handled at ts 150, newer reply at 200 -> automatically reopened.
  const reopened = applyLocalSlackState([it], { [it.id]: { handled: true, handledAtTs: "150.0", linkedJiraKey: "PROJ-9" } }, now);
  assert.equal(reopened[0].handled, false);
  assert.equal(reopened[0].linkedJiraKey, "PROJ-9");

  // Handled at ts 200 -> stays handled.
  const stayed = applyLocalSlackState([it], { [it.id]: { handled: true, handledAtTs: "200.0" } }, now);
  assert.equal(stayed[0].handled, true);
});

test("buildNeedsYou includes active slack_pending and hides snoozed/handled items", () => {
  const now = Date.parse("2026-12-28T15:00:00Z");
  const s1 = slackMessageToWorkItem({ teamId: "T1", channelId: "C1", channelName: "#api", ts: "100.0", signal: "mention", author: "Ana", preview: "Check PROJ-1" }, "ws");
  const s2 = { ...slackMessageToWorkItem({ teamId: "T1", channelId: "C2", channelName: "#qa", ts: "101.0", signal: "dm", author: "Bob", preview: "Later" }, "ws"), snoozedUntil: "2026-12-28T16:00:00Z" };
  const s3 = { ...slackMessageToWorkItem({ teamId: "T1", channelId: "C3", channelName: "#ui", ts: "102.0", signal: "saved", author: "Cat", preview: "Done" }, "ws"), handled: true };
  const list = buildNeedsYou([s1, s2, s3], new Map(), new Map(), null, now);
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, "slack_pending");
  assert.equal(list[0].key, "#api");
});

test("adhoc and slack WorkItems integrate cleanly into planner helpers and prompts", () => {
  const slack = slackMessageToWorkItem({ teamId: "T1", channelId: "C1", channelName: "#billing", ts: "100.0", signal: "mention", author: "Sam", preview: "Fix rounding copy", permalink: "https://ex.slack.com/p1" }, "ws");
  const adhoc = createAdhocWorkItem({ title: "Audit rate limits", priority: "high", notes: "From sync", repoHint: "github.com/example/api", scheduled: true });

  assert.match(suggestBranchName(slack), /^agent\/slack-/);
  assert.match(suggestBranchName(adhoc), /^agent\/adhoc-/);
  assert.match(buildStepPrompt({ mode: "work" }, slack), /Fix rounding copy/);
  assert.match(buildStepPrompt({ mode: "work" }, adhoc), /From sync/);

  let plan = buildDeterministicPlan([slack, adhoc], new Map(), null, { project: "PROJ" });
  // Unscheduled slack stays out of waves; scheduled ad-hoc is included.
  assert.equal(Object.keys(plan.workItems).includes(adhoc.id), true);
  assert.equal(Object.keys(plan.workItems).includes(slack.id), false);

  plan = scheduleWorkItem(plan, slack, { waveIndex: 0, repoRemote: "unassigned" });
  const tr = plan.waves[0].tracks.find((t) => t.steps.some((s) => s.workItemId === slack.id));
  assert.ok(tr);
  plan = setTrackRepo(plan, tr.id, "github.com/example/web");
  const updatedTr = plan.waves[0].tracks.find((t) => t.id === tr.id);
  assert.equal(updatedTr.repoRemote, "github.com/example/web");
  assert.equal(updatedTr.pinned, true);

  plan = removeWorkItemFromPlan(plan, slack.id);
  assert.equal(plan.waves[0].tracks.some((t) => t.steps.some((s) => s.workItemId === slack.id)), false);
});

test("computeStatusSummary aggregates Jira, Slack, blocked, drift, and running wave counts", () => {
  const summary = computeStatusSummary({
    needsYou: [
      { kind: "agent_blocked" },
      { kind: "status_drift" },
      { kind: "slack_pending" },
      { kind: "slack_pending" },
    ],
    plan: {
      waves: [
        { tracks: [{ status: "in_progress", steps: [{ status: "running" }] }] },
        { tracks: [{ status: "pending", steps: [{ status: "pending" }] }] },
      ],
    },
    slackAuth: { ok: true },
  });
  assert.equal(summary.jiraAttention, 2);
  assert.equal(summary.driftCount, 1);
  assert.equal(summary.blockedCount, 1);
  assert.equal(summary.slackPending, 2);
  assert.equal(summary.totalNeedsYou, 4);
  assert.equal(summary.runningWaves, 1);
  assert.equal(summary.runningWaveLabel, "W1");
  assert.equal(summary.slackConnected, true);
});
