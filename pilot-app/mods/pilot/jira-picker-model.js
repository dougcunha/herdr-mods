// Pure Jira Issue Picker model for adding Jira tasks directly from Pilot.
// Zero herdr/gpui imports: tested directly with `node --test`.

const JIRA_KEY_RE = /^[A-Za-z][A-Za-z0-9_]+-\d+$/;
const DIGITS_RE = /^\d+$/;
const quoteJql = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Collect deduplicated Jira site/project targets from Herdr shared settings. */
export function extractJiraTargets({ defaultJira = null, spaceLinks = null, jiraSites = null } = {}) {
  const seen = new Set();
  const out = [];

  const push = (rawSite, rawProject = "", rawFilter = "", rawLabel = "") => {
    const site = String(rawSite ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "");
    if (!site) return;
    const project = String(rawProject ?? "").trim().toUpperCase();
    const filter = String(rawFilter ?? "").trim();
    const id = `${site}|${project}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({
      id,
      site,
      project,
      filter,
      label: rawLabel || (project ? `${project} (${site})` : site),
    });
  };

  if (defaultJira && typeof defaultJira === "object" && defaultJira.site) {
    push(defaultJira.site, defaultJira.project || "", defaultJira.filter || "", defaultJira.project ? `${String(defaultJira.project).toUpperCase()} (default)` : "");
  }
  if (spaceLinks && typeof spaceLinks === "object") {
    for (const link of Object.values(spaceLinks)) {
      const j = link?.jira;
      if (j?.site) push(j.site, j.project || j.key || "", j.filter || "");
    }
  }
  if (Array.isArray(jiraSites)) {
    for (const site of jiraSites) {
      if (typeof site === "string") push(site);
    }
  }

  return out;
}

/** Build a JQL query for exact key lookup, text search, or default open issues. */
export function buildJiraSearchJql({ project = "", filter = "", query = "" } = {}) {
  const proj = String(project ?? "").trim().toUpperCase();
  const q = String(query ?? "").trim();
  const f = String(filter ?? "").trim();
  const projClause = proj ? `project = ${quoteJql(proj)} AND ` : "";

  if (JIRA_KEY_RE.test(q)) {
    return `key = ${quoteJql(q.toUpperCase())}`;
  }
  if (DIGITS_RE.test(q) && proj) {
    return `key = ${quoteJql(`${proj}-${q}`)}`;
  }
  if (q) {
    return `${projClause}text ~ ${quoteJql(q)} ORDER BY updated DESC`;
  }
  if (f) {
    const hasOrder = /\border\s+by\b/i.test(f);
    return `${projClause}(${f})${hasOrder ? "" : " ORDER BY updated DESC"}`;
  }
  return `${projClause}statusCategory != Done ORDER BY updated DESC`;
}

/** Extract plain text from Jira Cloud ADF (Atlassian Document Format) or plain strings. */
export function adfToText(node) {
  if (!node) return "";
  if (typeof node === "string") return node.slice(0, 6000);
  if (typeof node !== "object") return "";
  const parts = [];
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "text" && typeof n.text === "string") {
      parts.push(n.text);
      return;
    }
    if (n.type === "hardBreak") {
      parts.push("\n");
      return;
    }
    if (n.type === "mention") {
      parts.push(String(n.attrs?.text || "@user"));
      return;
    }
    if (Array.isArray(n.content)) {
      for (const child of n.content) walk(child);
    }
    if (["paragraph", "heading", "listItem", "blockquote", "codeBlock"].includes(n.type)) {
      parts.push("\n");
    }
  };
  walk(node);
  return parts.join("").replace(/\n{3,}/g, "\n\n").trim().slice(0, 6000);
}

/** Normalize a raw Jira REST v3 issue into a Pilot staging/picker item. */
export function normalizeJiraPickerIssue(raw, site) {
  const f = raw?.fields ?? {};
  const cleanSite = String(site ?? "").trim().toLowerCase();
  const key = String(raw?.key ?? "").trim();
  const components = Array.isArray(f.components)
    ? f.components.map((c) => String(c?.name ?? c ?? "").trim()).filter(Boolean)
    : [];
  const labels = Array.isArray(f.labels)
    ? f.labels.map((l) => String(l ?? "").trim()).filter(Boolean)
    : [];

  return {
    source: "jira",
    key,
    site: cleanSite,
    dedupeKey: `jira:${cleanSite}:${key}`,
    title: String(f.summary ?? key).trim(),
    url: cleanSite && key ? `https://${cleanSite}/browse/${key}` : "",
    issueType: String(f.issuetype?.name ?? "").trim(),
    status: String(f.status?.name ?? "").trim(),
    priority: String(f.priority?.name ?? "").trim(),
    components,
    labels,
    description: adfToText(f.description),
    assignee: String(f.assignee?.displayName ?? "").trim(),
  };
}

/** Instant client-side filter over fetched Jira picker issues. */
export function filterJiraIssues(issues = [], query = "") {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return Array.isArray(issues) ? issues : [];
  return (Array.isArray(issues) ? issues : []).filter((it) => {
    const hay = [
      it?.key,
      it?.title,
      it?.status,
      it?.issueType,
      ...(Array.isArray(it?.components) ? it.components : []),
      ...(Array.isArray(it?.labels) ? it.labels : []),
      it?.assignee,
    ].filter(Boolean).join(" ").toLowerCase();
    return hay.includes(q);
  });
}

function resolveTaskJiraSite(task, defaultSite = "") {
  const fromMeta = String(task?.issueMeta?.site ?? "").trim().toLowerCase();
  if (fromMeta) return fromMeta;
  const fromUrl = /^https?:\/\/([^/?#]+)\//i.exec(String(task?.url ?? ""))?.[1]?.replace(/^.*@/, "").replace(/:\d+$/, "").toLowerCase();
  if (fromUrl) return fromUrl;
  return String(defaultSite ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "");
}

/** Build props to open the native `issues` Jira detail dialog from a Pilot task. */
export function buildIssueDetailDialogProps(batch, task, { defaultSite = "" } = {}) {
  if (!task || task.source !== "jira" || !task.key) return null;
  const site = resolveTaskJiraSite(task, defaultSite);
  if (!site) return null;

  const toEntry = (t) => {
    const s = resolveTaskJiraSite(t, defaultSite);
    if (!s || t?.source !== "jira" || !t?.key) return null;
    return {
      key: t.key,
      site: s,
      fields: {
        summary: t.title || t.key,
        status: t.issueMeta?.status ? { name: t.issueMeta.status } : undefined,
        priority: t.issueMeta?.priority ? { name: t.issueMeta.priority } : undefined,
        issuetype: t.issueMeta?.issueType ? { name: t.issueMeta.issueType } : undefined,
        labels: Array.isArray(t.issueMeta?.labels) ? [...t.issueMeta.labels] : [],
      },
    };
  };

  const list = (batch?.tasks ?? [task]).map(toEntry).filter(Boolean);
  if (!list.some((x) => x.key === task.key)) {
    const self = toEntry(task);
    if (self) list.unshift(self);
  }

  const repo = task.repoPath
    ? {
      main: task.repoPath,
      cwd: task.repoPath,
      on: task.machine && task.machine !== "local" ? task.machine : null,
    }
    : null;

  return {
    dialog: "page",
    from: "pilot",
    key: task.key,
    list,
    repo,
  };
}

/** Props of the Jira checklist dialog of `issues`. `repoMain` is the checkout that issue actions run in. */
export function buildChecklistDialogProps(task, { defaultSite = "", repoMain = "" } = {}) {
  if (!task || task.source !== "jira" || !task.key) return null;
  const site = resolveTaskJiraSite(task, defaultSite);
  if (!site) return null;
  const on = task.machine && task.machine !== "local" ? task.machine : null;
  return { dialog: "checklist", from: "pilot", site, key: task.key, repo: repoMain ? { main: repoMain, on } : null };
}
