// Pure Slack Web API & unified WorkItem helpers for Sprint Pilot.
// Zero `herdr` imports — unit tested directly in Node.

const SIGNAL_RANK = { dm: 0, mention: 1, thread: 2, saved: 3 };
const ALLOWED_SUBTYPES = new Set([undefined, null, "", "thread_broadcast", "file_share", "me_message"]);
const SLACK_ID_RE = /^[A-Z0-9]+$/i;

function slugPart(text, max = 24) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

/** Parse comma-separated `x-oauth-scopes` response header into a lowercase Set. */
export function parseScopes(header) {
  const out = new Set();
  for (const raw of String(header ?? "").split(",")) {
    const s = raw.trim().toLowerCase();
    if (s) out.add(s);
  }
  return out;
}

/** Identify Slack token kind from its prefix. */
export function detectTokenType(token) {
  const t = String(token ?? "").trim();
  if (t.startsWith("xoxp-")) return "user";
  if (t.startsWith("xoxb-")) return "bot";
  return "unknown";
}

/** Compute active collectors and human-readable degradation hints from granted scopes. */
export function capabilitiesOf(scopes, tokenType = "unknown") {
  const set = scopes instanceof Set ? scopes : parseScopes(scopes);
  const isBotToken = tokenType === "bot";
  const mentions = set.has("search:read") && !isBotToken;
  const dms = set.has("im:read") && set.has("im:history");
  const threads = set.has("search:read") || set.has("channels:history") || set.has("groups:history") || set.has("mpim:history");
  const saved = set.has("stars:read");
  const users = set.has("users:read");
  const reply = set.has("chat:write");

  const missingHints = [];
  if (isBotToken) {
    missingHints.push("Bot token (xoxb-) detected: personal @mentions, DMs, and Saved items require a User token (xoxp-).");
  }
  if (!mentions && !isBotToken) missingHints.push("Missing search:read for @mentions.");
  if (!dms && !isBotToken) missingHints.push("Missing im:read / im:history for unanswered DMs.");
  if (!threads) missingHints.push("Missing history scopes (channels:history, groups:history, mpim:history, or search:read) for joined threads.");
  if (!saved && !isBotToken) missingHints.push("Missing stars:read for saved/Later items.");
  if (!users) missingHints.push("Missing users:read (author names will show as user IDs).");
  if (!reply) missingHints.push("Missing chat:write (read-only mode; opens Slack app to reply).");

  return { mentions, dms, threads, saved, users, reply, isBotToken, missingHints };
}

/** Parse a Slack timestamp string (e.g. "1735390000.123400") into epoch milliseconds. */
export function slackTsMs(ts) {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : 0;
}

/** Convert a Slack timestamp string to ISO 8601 (or empty string if invalid). */
export function slackTsToIso(ts) {
  const ms = slackTsMs(ts);
  return ms > 0 ? new Date(ms).toISOString() : "";
}

/** Build a Slack desktop deep-link (`slack://channel?team=T&id=C&message=ts`). */
export function slackDeepLink(teamId, channelId, ts) {
  const t = String(teamId ?? "").trim();
  const c = String(channelId ?? "").trim();
  const m = String(ts ?? "").trim();
  if (!SLACK_ID_RE.test(t) || !SLACK_ID_RE.test(c)) return "";
  const msgPart = m && /^\d+(\.\d+)?$/.test(m) ? `&message=${encodeURIComponent(m)}` : "";
  return `slack://channel?team=${encodeURIComponent(t)}&id=${encodeURIComponent(c)}${msgPart}`;
}

/**
 * Determine if a DM or thread needs the current user's reply.
 * Filters out system subtypes; optionally requires the user to have participated.
 */
export function isUnansweredByMe(messages, myUserId, { requireParticipation = false } = {}) {
  const me = String(myUserId ?? "").trim();
  const valid = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && ALLOWED_SUBTYPES.has(m.subtype) && !m.bot_id)
    .sort((a, b) => slackTsMs(a.ts) - slackTsMs(b.ts));
  if (!valid.length) return { pending: false, latest: null };
  if (requireParticipation && (!me || !valid.some((m) => m.user === me))) {
    return { pending: false, latest: valid.at(-1) ?? null };
  }
  const latest = valid.at(-1);
  const pending = Boolean(latest && latest.user && me && latest.user !== me);
  return { pending, latest };
}

function cleanPreview(text, max = 140) {
  const s = String(text ?? "")
    .replace(/<@([A-Z0-9]+)\|([^>]+)>/g, "@$2")
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, "#$1")
    .replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, "$2")
    .replace(/<(https?:\/\/[^>]+)>/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "(message with attachment)";
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** Convert a collected Slack message entry into the canonical Sprint Pilot WorkItem. */
export function slackMessageToWorkItem(entry, workspace) {
  const ws = String(workspace ?? "").trim();
  const channelId = String(entry?.channelId ?? "").trim();
  const ts = String(entry?.ts ?? "").trim();
  const threadTs = String(entry?.threadTs || "").trim() || null;
  const latestTs = String(entry?.latestTs || ts).trim();
  const signal = SIGNAL_RANK[entry?.signal] != null ? entry.signal : "mention";
  const keyTs = threadTs || ts;
  const id = `slack:${slugPart(ws, 24) || "ws"}:${channelId}:${keyTs}`;
  const preview = cleanPreview(entry?.preview ?? entry?.text ?? "");
  const deepLink = entry?.deepLink || slackDeepLink(entry?.teamId, channelId, latestTs || ts);
  const permalink = String(entry?.permalink ?? "").trim();
  const channelName = String(entry?.channelName ?? (signal === "dm" ? "DM" : channelId)).trim();

  return {
    id,
    kind: "slack",
    title: preview,
    priority: signal === "dm" || signal === "mention" ? "high" : "medium",
    priorityName: signal === "dm" || signal === "mention" ? "High" : "Medium",
    status: signal === "saved" ? "Saved" : signal === "dm" ? "DM" : signal === "thread" ? "Thread" : "Mention",
    statusCategory: "new",
    url: deepLink || permalink,
    jira: null,
    slack: {
      workspace: ws,
      teamId: String(entry?.teamId ?? ""),
      channelId,
      channelName,
      ts,
      threadTs,
      latestTs,
      permalink,
      deepLink,
      signal,
      author: String(entry?.author ?? entry?.authorId ?? "Someone"),
      authorId: String(entry?.authorId ?? ""),
      preview,
      updatedAt: slackTsToIso(latestTs) || new Date().toISOString(),
    },
    linkedJiraKey: null,
    repoHint: "",
    notes: "",
    snoozedUntil: null,
    handled: false,
    scheduled: false,
  };
}

/** Deduplicate Slack WorkItems by ID, keeping strongest signal and newest latestTs. */
export function dedupeSlackItems(items) {
  const byId = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    if (!it?.id || !it.slack) continue;
    const prev = byId.get(it.id);
    if (!prev) {
      byId.set(it.id, it);
      continue;
    }
    const prevRank = SIGNAL_RANK[prev.slack.signal] ?? 99;
    const curRank = SIGNAL_RANK[it.slack.signal] ?? 99;
    const prevMs = slackTsMs(prev.slack.latestTs);
    const curMs = slackTsMs(it.slack.latestTs);
    const useCurSignal = curRank < prevRank;
    const useCurMsg = curMs >= prevMs;
    const winner = useCurMsg ? it : prev;
    const sigWinner = useCurSignal ? it : prev;
    byId.set(it.id, {
      ...winner,
      priority: sigWinner.priority,
      priorityName: sigWinner.priorityName,
      status: sigWinner.status,
      slack: {
        ...winner.slack,
        signal: sigWinner.slack.signal,
        permalink: winner.slack.permalink || prev.slack.permalink || it.slack.permalink,
        deepLink: winner.slack.deepLink || prev.slack.deepLink || it.slack.deepLink,
      },
    });
  }
  return [...byId.values()].sort((a, b) => {
    const sr = (SIGNAL_RANK[a.slack.signal] ?? 9) - (SIGNAL_RANK[b.slack.signal] ?? 9);
    if (sr !== 0) return sr;
    return slackTsMs(b.slack.latestTs) - slackTsMs(a.slack.latestTs);
  });
}

/**
 * Overlay saved local Slack state (handled, snoozedUntil, linkedJiraKey, scheduled, repoHint, priority).
 * Auto-reopens items when a newer Slack message arrives after `handledAtTs`.
 */
export function applyLocalSlackState(slackItems, localSlackMap = {}, nowMs = Date.now()) {
  const map = localSlackMap && typeof localSlackMap === "object" ? localSlackMap : {};
  return (Array.isArray(slackItems) ? slackItems : []).map((it) => {
    const saved = map[it.id];
    if (!saved || typeof saved !== "object") return it;
    const latestMs = slackTsMs(it.slack?.latestTs);
    const handledAtMs = slackTsMs(saved.handledAtTs);
    const newerReply = handledAtMs > 0 && latestMs > handledAtMs;
    let handled = Boolean(saved.handled);
    let snoozedUntil = saved.snoozedUntil ?? null;
    if (newerReply) {
      handled = false;
      snoozedUntil = null;
    } else if (snoozedUntil) {
      const untilMs = new Date(snoozedUntil).getTime();
      if (!Number.isFinite(untilMs) || untilMs <= nowMs) snoozedUntil = null;
    }
    return {
      ...it,
      handled,
      snoozedUntil,
      linkedJiraKey: saved.linkedJiraKey ?? it.linkedJiraKey ?? null,
      scheduled: saved.scheduled != null ? Boolean(saved.scheduled) : Boolean(it.scheduled),
      repoHint: saved.repoHint ?? it.repoHint ?? "",
      priority: saved.priority ?? it.priority,
      priorityName: saved.priorityName ?? it.priorityName,
    };
  });
}

/** Create a canonical first-class Ad-hoc WorkItem. */
export function createAdhocWorkItem({
  title,
  priority = "medium",
  notes = "",
  repoHint = "",
  linkedJiraKey = null,
  scheduled = true,
} = {}) {
  const cleanTitle = String(title ?? "").trim();
  const p = ["highest", "high", "medium", "low"].includes(String(priority).toLowerCase())
    ? String(priority).toLowerCase()
    : "medium";
  const pName = p.charAt(0).toUpperCase() + p.slice(1);
  const id = `adhoc:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    kind: "adhoc",
    title: cleanTitle || "Untitled task",
    priority: p,
    priorityName: pName,
    status: "Ad-hoc",
    statusCategory: "new",
    url: "",
    jira: null,
    slack: null,
    linkedJiraKey: linkedJiraKey ? String(linkedJiraKey).trim().toUpperCase() : null,
    repoHint: String(repoHint ?? "").trim(),
    notes: String(notes ?? "").trim(),
    snoozedUntil: null,
    handled: false,
    scheduled: Boolean(scheduled),
    createdAt: new Date().toISOString(),
  };
}

/** Compute compact live summary published to `shared("sprint-pilot.statusSummary")` for the status chip. */
export function computeStatusSummary({ needsYou = [], workItems = [], plan = null, slackAuth = null, slackError = "" } = {}) {
  let jiraAttention = 0;
  let driftCount = 0;
  let slackPending = 0;
  let blockedCount = 0;
  for (const ny of Array.isArray(needsYou) ? needsYou : []) {
    if (ny?.kind === "slack_pending") slackPending++;
    else if (ny?.kind === "status_drift") { driftCount++; jiraAttention++; }
    else if (ny?.kind === "agent_blocked") { blockedCount++; jiraAttention++; }
    else if (ny) jiraAttention++;
  }
  // If needsYou wasn't supplied with Slack items (e.g., background status poll), fall back to workItems count.
  if (!needsYou.length && Array.isArray(workItems) && workItems.length) {
    const now = Date.now();
    slackPending = workItems.filter((w) => {
      if (w?.kind !== "slack" || w.handled) return false;
      if (w.snoozedUntil && new Date(w.snoozedUntil).getTime() > now) return false;
      return true;
    }).length;
  }

  let runningWaves = 0;
  let runningWaveLabel = "";
  for (const [idx, w] of (plan?.waves ?? []).entries()) {
    const isRunning = (w?.tracks ?? []).some((tr) =>
      tr?.status === "in_progress" || (tr?.steps ?? []).some((s) => s?.status === "running"),
    );
    if (isRunning) {
      runningWaves++;
      if (!runningWaveLabel) runningWaveLabel = `W${idx + 1}`;
    }
  }

  return {
    updatedAt: Date.now(),
    jiraAttention,
    driftCount,
    slackPending,
    blockedCount,
    runningWaves,
    runningWaveLabel,
    totalNeedsYou: jiraAttention + slackPending,
    slackConnected: Boolean(slackAuth?.ok),
    slackError: String(slackError ?? ""),
  };
}
