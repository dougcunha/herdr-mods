// Pure data model helpers for Sprint Pilot (zero `herdr` imports — unit tested in Node).

const ISSUE_KEY_RE = /\b([A-Z][A-Z0-9_]{1,12}-\d+)\b/g;

const DEFAULT_STARTED_CANDIDATES = ["In Progress", "Em andamento", "Doing", "Development", "In Development"];
const DEFAULT_READY_CANDIDATES = ["Ready to Test", "Ready for QA", "Ready for Test", "Code Review", "In Review", "Review", "QA", "Pronto para teste", "Em revisão"];
const DEFAULT_SUBTASK_DONE_CANDIDATES = ["Done", "Concluído", "Concluido", "Closed", "Resolved", "Feito", "Finalizado"];

/** Extract unique uppercase Jira issue keys from arbitrary text. */
export function extractIssueKeys(text) {
  if (!text) return [];
  const seen = new Set();
  const out = [];
  for (const m of String(text).matchAll(ISSUE_KEY_RE)) {
    const key = m[1];
    if (!seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

/** Normalize SSH or HTTPS git remote URLs into `host/owner/repo` (lowercase). */
export function normalizeRemote(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  let cleaned = raw
    .replace(/^git\+/, "")
    .replace(/^ssh:\/\//i, "")
    .replace(/^https?:\/\//i, "")
    .replace(/^[^@/]+@/, "");
  // Convert SCP-style `github.com:owner/repo.git` to `github.com/owner/repo`.
  if (!cleaned.includes("/") || /^[^/:]+:[^/]+/.test(cleaned)) {
    cleaned = cleaned.replace(/^([^/:]+):/, "$1/");
  }
  cleaned = cleaned.replace(/\/+$/, "").replace(/\.git$/i, "").replace(/\/+$/, "").toLowerCase();
  return cleaned;
}

const unquote = (s) => s.replace(/\\(.)/g, "$1");

/** Split comma-separated names into a deduplicated trimmed array. */
export function splitNames(text) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text ?? "").split(",")) {
    const n = raw.trim();
    if (n && !seen.has(n.toLowerCase())) {
      seen.add(n.toLowerCase());
      out.push(n);
    }
  }
  return out;
}

function parseComponentValue(rest) {
  const text = String(rest ?? "").trim();
  const strings = [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => unquote(m[1]));
  if (text.startsWith("[")) return splitNames(strings.join(","));
  return splitNames(strings[0] ?? "");
}

/**
 * Parse `components` declarations from `.herdr/jira.toml`:
 * `{ top: string[] | null, byKey: Map<string, string[]> }`.
 */
export function parseJiraTomlComponents(text) {
  const out = { top: null, byKey: new Map() };
  let block = null; // null = top-level, { key, components } = [[project]], false = other section
  const close = () => {
    if (block && block.key && block.components) out.byKey.set(block.key, block.components);
  };
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line === "[[project]]") {
      close();
      block = { key: null, components: null };
      continue;
    }
    if (line.startsWith("[")) {
      close();
      block = false;
      continue;
    }
    const m = /^([A-Za-z_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    if (m[1] === "components") {
      const names = parseComponentValue(m[2]);
      if (block === null) out.top = names;
      else if (block) block.components = names;
    } else if (m[1] === "key" && block) {
      block.key = /^"((?:[^"\\]|\\.)*)"/.exec(m[2].trim())?.[1] ?? null;
    }
  }
  close();
  return out;
}

/**
 * Resolve the matching repository entry for an issue's Jira components.
 * Precedence per repo: project-specific `components` > top-level `components` > repo folder name.
 */
export function resolveRepoForComponents(components, projectKey, repoCatalog = []) {
  const wanted = new Set((components ?? []).map((c) => String(c).trim().toLowerCase()).filter(Boolean));
  if (!wanted.size || !Array.isArray(repoCatalog) || !repoCatalog.length) return null;

  let folderMatch = null;
  let topMatch = null;
  for (const repo of repoCatalog) {
    if (!repo) continue;
    const file = repo.componentsFile ?? { top: null, byKey: new Map() };
    const byKey = file.byKey instanceof Map
      ? file.byKey.get(projectKey)
      : file.byKey?.[projectKey];
    if (Array.isArray(byKey) && byKey.some((c) => wanted.has(c.toLowerCase()))) {
      return { repoRemote: repo.repoRemote || "", repoName: repo.name || "", localPath: repo.localPath || "" };
    }
    if (!topMatch && Array.isArray(file.top) && file.top.some((c) => wanted.has(c.toLowerCase()))) {
      topMatch = repo;
    }
    if (!folderMatch && repo.name && wanted.has(String(repo.name).toLowerCase())) {
      folderMatch = repo;
    }
  }
  const hit = topMatch ?? folderMatch;
  return hit ? { repoRemote: hit.repoRemote || "", repoName: hit.name || "", localPath: hit.localPath || "" } : null;
}

/** Safely parse per-project JSON status mappings from settings. */
export function parseStatusMappings(rawJson) {
  if (!rawJson) return {};
  if (typeof rawJson === "object" && !Array.isArray(rawJson)) return rawJson;
  try {
    const parsed = JSON.parse(String(rawJson));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Resolve started/ready target statuses and fallback candidate names for a Jira project. */
export function resolveProjectStatusMapping(projectKey, { rawJson = "", startedStatus = "", readyStatus = "" } = {}) {
  const all = parseStatusMappings(rawJson);
  const proj = all[projectKey] ?? all[String(projectKey ?? "").toUpperCase()] ?? {};
  const started = String(proj.started || startedStatus || "In Progress").trim();
  const readyForTest = String(proj.readyForTest || readyStatus || "Ready to Test").trim();
  const subtaskDone = String(proj.subtaskDone || "Done").trim();
  const dedup = (arr) => {
    const seen = new Set();
    return arr.map((s) => String(s ?? "").trim()).filter((s) => {
      const k = s.toLowerCase();
      if (!s || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  return {
    started,
    readyForTest,
    subtaskDone,
    startedCandidates: dedup([started, ...(Array.isArray(proj.startedCandidates) ? proj.startedCandidates : []), ...DEFAULT_STARTED_CANDIDATES]),
    readyCandidates: dedup([readyForTest, ...(Array.isArray(proj.readyCandidates) ? proj.readyCandidates : []), ...DEFAULT_READY_CANDIDATES]),
    subtaskDoneCandidates: dedup([subtaskDone, ...(Array.isArray(proj.subtaskDoneCandidates) ? proj.subtaskDoneCandidates : []), ...DEFAULT_SUBTASK_DONE_CANDIDATES]),
  };
}

/** Numeric priority rank (lower = higher urgency). */
export function priorityRank(name) {
  const p = String(name ?? "").trim().toLowerCase();
  if (/^(highest|critical|blocker|p0|urgent|muito alta|crítica|critica)$/.test(p)) return 0;
  if (/^(high|major|p1|alta)$/.test(p)) return 1;
  if (/^(medium|normal|p2|média|media)$/.test(p)) return 2;
  if (/^(low|minor|p3|baixa)$/.test(p)) return 3;
  if (/^(lowest|trivial|p4|muito baixa)$/.test(p)) return 4;
  return 3;
}

/** Normalize priority label into canonical bucket (`highest` | `high` | `medium` | `low`). */
export function priorityBucket(name) {
  const r = priorityRank(name);
  if (r === 0) return "highest";
  if (r === 1) return "high";
  if (r === 2) return "medium";
  return "low";
}

function parseIssueLinks(issuelinks) {
  const out = [];
  for (const l of Array.isArray(issuelinks) ? issuelinks : []) {
    if (l?.outwardIssue?.key) {
      const label = String(l.type?.outward ?? "relates to").toLowerCase();
      const type = /block/.test(label) ? "blocks" : /relat/.test(label) ? "relates" : label;
      out.push({ type, key: l.outwardIssue.key, done: l.outwardIssue.fields?.status?.statusCategory?.key === "done" });
    }
    if (l?.inwardIssue?.key) {
      const label = String(l.type?.inward ?? "relates to").toLowerCase();
      const type = /is blocked by/.test(label) ? "blocked_by" : /relat/.test(label) ? "relates" : label;
      out.push({ type, key: l.inwardIssue.key, done: l.inwardIssue.fields?.status?.statusCategory?.key === "done" });
    }
  }
  return out;
}

/** Convert a slim or raw Jira REST issue into the canonical Sprint Pilot WorkItem. */
export function issueToWorkItem(raw, site, { reopened = false, lastOtherComment = null, repoHint = "", sprintName = null, sprintState = null, points = null } = {}) {
  const f = raw?.fields ?? {};
  const key = String(raw?.key ?? "");
  const project = key.includes("-") ? key.slice(0, key.lastIndexOf("-")) : "";
  const components = (Array.isArray(f.components) ? f.components : [])
    .map((c) => (typeof c === "string" ? c : c?.name))
    .filter(Boolean);
  const rawLinks = Array.isArray(raw?.links) ? raw.links : parseIssueLinks(f.issuelinks);
  const sprint = raw?.sprint ?? (sprintName ? { name: sprintName, state: sprintState ?? "active" } : null);
  return {
    id: `jira:${key}`,
    kind: "jira",
    title: String(f.summary ?? raw?.title ?? key),
    priority: priorityBucket(f.priority?.name ?? raw?.priority),
    priorityName: String(f.priority?.name ?? raw?.priority ?? "Medium"),
    status: String(f.status?.name ?? ""),
    statusCategory: String(f.status?.statusCategory?.key ?? "new"),
    url: site && key ? `https://${site}/browse/${key}` : "",
    jira: {
      site: String(site ?? ""),
      project,
      key,
      sprint: sprint?.name ?? null,
      sprintState: sprint?.state ?? null,
      issueType: String(f.issuetype?.name ?? ""),
      subtask: Boolean(f.issuetype?.subtask) || /^sub[- ]?(task|tarefa)/i.test(String(f.issuetype?.name ?? "")) || Boolean(raw?.subtask),
      assignee: f.assignee?.accountId ?? null,
      assigneeName: f.assignee?.displayName ?? "",
      reopened: Boolean(reopened || raw?.reopened),
      lastOtherCommentAt: lastOtherComment?.at ?? null,
      lastOtherCommentAuthor: lastOtherComment?.author ?? null,
      lastOtherCommentSnippet: lastOtherComment?.snippet ?? null,
      components,
      parentKey: f.parent?.key ?? null,
      points: typeof points === "number" ? points : (typeof raw?.points === "number" ? raw.points : null),
      links: rawLinks,
    },
    slack: null,
    linkedJiraKey: null,
    repoHint: String(repoHint ?? ""),
    notes: "",
    snoozedUntil: null,
    handled: false,
  };
}
