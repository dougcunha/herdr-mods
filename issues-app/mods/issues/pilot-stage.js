// Pure helper for staging selected Issues (Jira & GitHub) silently into Pilot.
// Zero herdr/gpui imports: tested directly with `node --test`.

export const KEY_PILOT_INBOX = "pilot.inbox";
export const KEY_PILOT_ACTIVE_KEYS = "pilot.activeKeys";

/** Return true when the Pilot kit mod is not disabled in `herdr-mods.disabled`. */
export function isPilotEnabled(disabledList) {
  return !(Array.isArray(disabledList) && disabledList.includes("pilot"));
}

/** Normalize a GitHub repo string to `owner/repo` lowercase (strips `github.com/` prefix). */
function normGithubRepo(raw) {
  return String(raw ?? "")
    .trim()
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, "")
    .replace(/^github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
}

/** Stable deduplication key shared between `issues` and `pilot`. */
export function pilotDedupeKey(issue) {
  if (!issue) return "";
  const isGh = issue.source === "github" || Boolean(issue.repo && String(issue.key ?? "").startsWith("#"));
  const key = String(issue.key ?? "").trim();
  if (!key) return "";
  if (isGh) {
    const repo = normGithubRepo(issue.repoRemote || issue.repo || "");
    return `gh:${repo}:${key}`;
  }
  const site = String(issue.site || "default").trim().toLowerCase();
  return `jira:${site}:${key}`;
}

/** True when the issue already exists in any Pilot draft or running batch. */
export function isIssueInPilot(issue, activeKeys) {
  const dk = pilotDedupeKey(issue);
  if (!dk) return false;
  const set = activeKeys instanceof Set ? activeKeys : new Set(Array.isArray(activeKeys) ? activeKeys : []);
  return set.has(dk);
}

function makeStageId() {
  return `stg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Normalize a Jira or GitHub issue object into a Pilot inbox item. */
export function normalizeStagingIssue(issue, context = {}) {
  const isGh = Boolean(context.isGithub ?? (issue?.repo && String(issue?.key ?? "").startsWith("#")));
  const f = issue?.fields ?? {};
  const key = String(issue?.key ?? "").trim();
  const site = isGh ? "" : String(issue?.site ?? "").trim();
  const repo = isGh ? String(issue?.repo ?? "").trim() : "";
  const repoPath = String(context.repoPath ?? "").trim().replace(/\\/g, "/");
  const repoRemote = String(context.repoRemote ?? (isGh && repo ? `github.com/${repo}` : "")).trim();
  const machine = String(context.machine || "local").trim() || "local";
  const description = typeof context.description === "string"
    ? context.description
    : (typeof f.description === "string" ? f.description : "");
  const dedupeKey = pilotDedupeKey({ source: isGh ? "github" : "jira", key, site, repo, repoRemote });

  return {
    id: makeStageId(),
    source: isGh ? "github" : "jira",
    key,
    dedupeKey,
    site,
    repoRemote,
    repoPath,
    machine,
    title: String(f.summary ?? issue?.title ?? key).trim(),
    url: String(context.url ?? issue?.url ?? (site && key ? `https://${site}/browse/${key}` : "")).trim(),
    issueType: String(f.issuetype?.name ?? "").trim(),
    status: String(f.status?.name ?? "").trim(),
    priority: String(f.priority?.name ?? "").trim(),
    components: Array.isArray(f.components) ? f.components.map((c) => String(c?.name ?? c ?? "").trim()).filter(Boolean) : [],
    labels: Array.isArray(f.labels) ? [...f.labels] : [],
    description: description.slice(0, 6000),
    extraFields: String(context.extraFields ?? "").slice(0, 4000),
    addedAt: new Date().toISOString(),
  };
}

/** Append normalized items to the inbox, skipping keys already in inbox or activeKeys. */
export function stageIssuesToInbox({ selected = [], currentInbox = [], activeKeys = [] } = {}) {
  const inbox = Array.isArray(currentInbox) ? [...currentInbox] : [];
  const seen = new Set(Array.isArray(activeKeys) ? activeKeys : []);
  for (const item of inbox) {
    if (item?.dedupeKey) seen.add(item.dedupeKey);
  }
  const added = [];
  let skipped = 0;
  for (const item of selected) {
    if (!item?.dedupeKey) {
      skipped++;
      continue;
    }
    if (seen.has(item.dedupeKey)) {
      skipped++;
      continue;
    }
    seen.add(item.dedupeKey);
    inbox.push(item);
    added.push(item);
  }
  return { nextInbox: inbox, addedCount: added.length, skippedCount: skipped, added };
}

/** Format user-facing toast text after clicking Send to Pilot. */
export function formatStageToast(addedCount, skippedCount) {
  if (addedCount === 0 && skippedCount > 0) {
    return {
      title: "Already in Pilot",
      body: `Skipped ${skippedCount} ${skippedCount === 1 ? "issue" : "issues"} already queued or active in Pilot.`,
      level: "warning",
    };
  }
  const addedText = `Added ${addedCount} ${addedCount === 1 ? "issue" : "issues"} to Pilot Staging`;
  if (skippedCount > 0) {
    return {
      title: addedText,
      body: `Skipped ${skippedCount} duplicate ${skippedCount === 1 ? "item" : "items"}.`,
      level: "success",
    };
  }
  return {
    title: addedText,
    body: "Open Pilot whenever you're ready to configure and start.",
    level: "success",
  };
}
