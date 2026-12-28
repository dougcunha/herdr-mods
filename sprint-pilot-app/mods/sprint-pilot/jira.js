// Jira Cloud REST integration for Sprint Pilot.
// Reuses the OS Credential Manager sign-in (`herdr-jira:<site>`) via jira-client.js.
// Strictly human-owned writes: transitions execute only on explicit user clicks.

import { shared, setShared, readTextFile, panes } from "herdr";
import { call, cleanSite, validSite } from "./jira-client.js";
import { issueToWorkItem, resolveRepoForComponents, resolveProjectStatusMapping } from "./model.js";

const CAP = 250;
const FIELDS = ["summary", "status", "priority", "issuetype", "assignee", "reporter", "labels", "parent", "updated", "issuelinks", "components", "comment"];
const REOPENED_RE = /re-?open|reabert/i;
const COMMENT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const quoteJql = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export const CHANGED = "issues.changed";

/** Parse `[[project]]` blocks from `.herdr/jira.toml`. */
function parseTomlProjects(text) {
  const projects = [];
  let current = null;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line === "[[project]]") { current = {}; projects.push(current); continue; }
    const m = /^([A-Za-z_]+)\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(line);
    if (m && current) current[m[1]] = m[2].replace(/\\(.)/g, "$1");
  }
  return projects
    .filter((p) => p.site && p.key)
    .map((p) => ({ ...p, site: cleanSite(p.site) }))
    .filter((p) => validSite(p.site) && /^[A-Z][A-Z0-9_]+$/.test(p.key));
}

/**
 * Resolve the active Jira project `{ site, key, filter }` from:
 *   1. `shared("issues.defaultJira")`
 *   2. first Jira link in `shared("space-links")`
 *   3. `.herdr/jira.toml` in an open local pane folder
 */
export async function resolveProject() {
  const def = shared("issues.defaultJira");
  const defSite = cleanSite(def?.site ?? "");
  const defKey = String(def?.key ?? "").trim().toUpperCase();
  if (validSite(defSite) && /^[A-Z][A-Z0-9_]+$/.test(defKey)) {
    return { site: defSite, key: defKey, filter: String(def?.filter ?? "").trim(), source: "default" };
  }

  const links = shared("space-links") ?? {};
  for (const val of Object.values(links)) {
    const site = cleanSite(val?.jira?.site ?? "");
    const key = String(val?.jira?.key ?? "").trim().toUpperCase();
    if (validSite(site) && /^[A-Z][A-Z0-9_]+$/.test(key)) {
      return { site, key, filter: String(val?.jira?.filter ?? "").trim(), source: "space-link" };
    }
  }

  const seen = new Set();
  for (const p of panes() ?? []) {
    if (!p?.cwd || (typeof p.terminal === "string" && p.terminal.includes("/"))) continue;
    const norm = String(p.cwd).replace(/\\/g, "/").replace(/\/+$/, "");
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    const text = await readTextFile(`${norm}/.herdr/jira.toml`).catch(() => null);
    if (!text) continue;
    const first = parseTomlProjects(text)[0];
    if (first) return { site: first.site, key: first.key, filter: String(first.filter ?? "").trim(), source: "jira.toml" };
  }
  return null;
}

const fieldLists = new Map();
function fieldList(site) {
  if (!fieldLists.has(site)) {
    fieldLists.set(site, call(site, "/rest/api/3/field").catch((e) => { fieldLists.delete(site); throw e; }));
  }
  return fieldLists.get(site);
}

async function metaFields(site) {
  const all = await fieldList(site);
  const sprint = all.find((f) => f.schema?.custom === "com.pyxis.greenhopper.jira:gh-sprint")
    ?? all.find((f) => /^sprint$/i.test(String(f.name ?? "")));
  const points = all.filter((f) => /^story ?points?( estimate)?$|^story point estimate$/i.test(String(f.name ?? "").trim())).map((f) => f.id);
  const rank = all.find((f) => f.schema?.custom === "com.pyxis.greenhopper.jira:gh-lexo-rank")
    ?? all.find((f) => /^rank$/i.test(String(f.name ?? "").trim()));
  return { sprint: sprint?.id ?? null, points, rank: rank?.id ?? null };
}

const accounts = new Map();
export function myAccount(site) {
  if (!accounts.has(site)) {
    accounts.set(site, call(site, "/rest/api/3/myself")
      .then((m) => (m?.accountId ? { accountId: m.accountId, displayName: m.displayName ?? "" } : null))
      .catch((e) => { accounts.delete(site); throw e; }));
  }
  return accounts.get(site);
}

const projectStatuses = new Map();
function statusesOf(site, key) {
  const k = `${site}|${key}`;
  if (!projectStatuses.has(k)) {
    projectStatuses.set(k, call(site, `/rest/api/3/project/${encodeURIComponent(key)}/statuses`)
      .then((types) => {
        const seen = new Map();
        for (const t of Array.isArray(types) ? types : []) {
          for (const st of t?.statuses ?? []) {
            const id = String(st?.id ?? "");
            if (!/^\d+$/.test(id) || seen.has(id)) continue;
            seen.set(id, { id, name: String(st?.name ?? ""), category: String(st?.statusCategory?.key ?? "") });
          }
        }
        return [...seen.values()];
      })
      .catch((e) => { projectStatuses.delete(k); throw e; }));
  }
  return projectStatuses.get(k);
}

function parseSprints(v) {
  return (Array.isArray(v) ? v : v ? [v] : []).map((s) => {
    if (s && typeof s === "object") {
      return { name: String(s.name ?? ""), state: String(s.state ?? "").toLowerCase(), id: s.id ?? null };
    }
    const part = (name) => {
      const x = new RegExp(`${name}=([^,\\]]*)`).exec(String(s))?.[1];
      return x && x !== "<null>" ? x : null;
    };
    const name = part("name");
    return name ? { name, state: (part("state") ?? "").toLowerCase(), id: Number(part("id")) || null } : null;
  }).filter((s) => s?.name);
}

function sprintOf(v) {
  const list = parseSprints(v);
  return list.find((s) => s.state === "active") ?? list.find((s) => s.state === "future") ?? list.at(-1) ?? null;
}

const splitSetting = (key) => {
  const raw = shared(key);
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  return String(raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
};

function reopenedClause(statuses, extra = [], from = [], useIds = true) {
  const extraSet = new Set(extra.map((s) => s.toLowerCase()));
  const fromSet = new Set(from.map((s) => s.toLowerCase()));
  const was = [];
  const left = [];
  for (const st of statuses) {
    const low = st.name.toLowerCase();
    if (st.category === "done" || REOPENED_RE.test(st.name) || extraSet.has(low)) was.push(st);
    else if (fromSet.has(low)) left.push(st);
  }
  const fmt = (list) => (useIds ? list.map((s) => s.id).join(", ") : [...new Set(list.map((s) => s.name))].map(quoteJql).join(", "));
  const parts = [];
  if (was.length) parts.push(`status WAS IN (${fmt(was)})`);
  if (left.length) {
    const v = fmt(left);
    parts.push(`(status WAS IN (${v}) AND status NOT IN (${v}))`);
  }
  return !parts.length ? null : parts.length === 1 ? parts[0] : `(${parts.join(" OR ")})`;
}

async function searchAll(site, jql, fields, max = CAP) {
  const out = [];
  let nextPageToken;
  do {
    const page = await call(site, "/rest/api/3/search/jql", {
      jql,
      fields,
      maxResults: Math.min(100, max - out.length),
      ...(nextPageToken ? { nextPageToken } : {}),
    });
    out.push(...(page?.issues ?? []));
    nextPageToken = page?.isLast ? null : page?.nextPageToken;
  } while (nextPageToken && out.length < max);
  return out;
}

async function reopenedKeys(project, baseJql, extra, from) {
  const statuses = await statusesOf(project.site, project.key).catch(() => []);
  const byId = reopenedClause(statuses, extra, from, true);
  if (!byId) return new Set();
  try {
    const issues = await searchAll(project.site, `${baseJql} AND ${byId}`, ["summary"]);
    return new Set(issues.map((i) => i?.key).filter(Boolean));
  } catch (e) {
    if (e?.status !== 400) return new Set();
    const byName = reopenedClause(statuses, extra, from, false);
    if (!byName) return new Set();
    const issues = await searchAll(project.site, `${baseJql} AND ${byName}`, ["summary"]).catch(() => []);
    return new Set(issues.map((i) => i?.key).filter(Boolean));
  }
}

function adfSnippet(body) {
  if (!body) return "";
  if (typeof body === "string") return body.replace(/\s+/g, " ").trim().slice(0, 120);
  const parts = [];
  const walk = (node) => {
    if (!node || parts.length > 30) return;
    if (typeof node.text === "string") parts.push(node.text);
    for (const c of node.content ?? []) walk(c);
  };
  walk(body);
  return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 120);
}

function lastOtherCommentFor(rawIssue, myAccountId) {
  const comments = rawIssue?.fields?.comment?.comments ?? [];
  if (!comments.length || !myAccountId) return null;
  const now = Date.now();
  let lastMine = 0;
  let newestOther = null;
  for (const c of comments) {
    const at = Date.parse(c?.created ?? "") || 0;
    const authorId = c?.author?.accountId ?? "";
    if (!at) continue;
    if (authorId === myAccountId) {
      if (at > lastMine) lastMine = at;
    } else if (!newestOther || at > newestOther.ms) {
      newestOther = {
        ms: at,
        at: c.created,
        author: c?.author?.displayName ?? "Someone",
        snippet: adfSnippet(c?.body),
      };
    }
  }
  if (!newestOther) return null;
  if (newestOther.ms <= lastMine) return null;
  if (now - newestOther.ms > COMMENT_WINDOW_MS) return null;
  return { at: newestOther.at, author: newestOther.author, snippet: newestOther.snippet };
}

/**
 * Fetch sprint WorkItems from Jira according to scope (`mine` | `all` | `unassigned`).
 * In `mine` scope, reopened open issues assigned to the user are included even outside the active sprint.
 */
export async function fetchSprintIssues(project, scope = "mine", repoCatalog = []) {
  const [me, mf] = await Promise.all([
    myAccount(project.site).catch(() => null),
    metaFields(project.site).catch(() => null),
  ]);
  const sprintField = mf?.sprint ?? null;
  const pointsFields = mf?.points ?? [];
  const fields = [...new Set([...FIELDS, ...(sprintField ? [sprintField] : []), ...pointsFields])];
  const extraReopened = splitSetting("issues.reopenedStatuses");
  const fromReopened = splitSetting("issues.returnedFromStatuses");

  const scopeClause = scope === "unassigned"
    ? " AND assignee is EMPTY"
    : scope === "mine"
      ? " AND assignee = currentUser()"
      : "";
  const sprintJql = `project = "${project.key}" AND statusCategory != Done AND sprint in openSprints()${scopeClause}`;
  const openBase = `project = "${project.key}" AND statusCategory != Done${scopeClause}`;

  const [sprintRaw, reopenedSet] = await Promise.all([
    searchAll(project.site, `${sprintJql} ORDER BY updated DESC`, fields),
    reopenedKeys(project, openBase, extraReopened, fromReopened),
  ]);

  const byKey = new Map();
  for (const r of sprintRaw) if (r?.key) byKey.set(r.key, r);

  // Pull reopened open issues that might live outside the active sprint.
  const missingReopened = [...reopenedSet].filter((k) => !byKey.has(k)).slice(0, 40);
  if (missingReopened.length) {
    const extraRaw = await searchAll(
      project.site,
      `key in (${missingReopened.map(quoteJql).join(", ")}) AND statusCategory != Done`,
      fields,
      missingReopened.length,
    ).catch(() => []);
    for (const r of extraRaw) if (r?.key) byKey.set(r.key, r);
  }

  const activeSprintNames = new Set();
  const items = [];
  for (const raw of byKey.values()) {
    const f = raw.fields ?? {};
    const sprint = sprintField ? sprintOf(f[sprintField]) : null;
    if (sprint?.state === "active") activeSprintNames.add(sprint.name);
    const pts = pointsFields.map((id) => f[id]).find((v) => typeof v === "number") ?? null;
    const statusName = String(f.status?.name ?? "");
    const reopened = reopenedSet.has(raw.key) || REOPENED_RE.test(statusName)
      || extraReopened.some((e) => e.toLowerCase() === statusName.toLowerCase());
    const components = (Array.isArray(f.components) ? f.components : []).map((c) => c?.name).filter(Boolean);
    const matchedRepo = resolveRepoForComponents(components, project.key, repoCatalog);
    const lastOtherComment = lastOtherCommentFor(raw, me?.accountId ?? null);
    items.push(issueToWorkItem(raw, project.site, {
      reopened,
      lastOtherComment,
      repoHint: matchedRepo?.repoRemote || "",
      sprintName: sprint?.name ?? null,
      sprintState: sprint?.state ?? null,
      points: pts,
    }));
  }

  const sprintLabel = [...activeSprintNames].slice(0, 2).join(", ") || "Active Sprint";
  return { items, sprintLabel, me };
}

/** Read current project status mapping from shared() settings. */
export function currentStatusMapping(projectKey) {
  return resolveProjectStatusMapping(projectKey, {
    rawJson: String(shared("sprint-pilot.statusMappings") ?? ""),
    startedStatus: String(shared("sprint-pilot.startedStatus") ?? ""),
    readyStatus: String(shared("sprint-pilot.readyStatus") ?? ""),
  });
}

// ---- Human-owned Jira transitions (same contract as issues-app/mods/issues/jira.js) ----

export const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export async function transitions(site, key) {
  const r = await call(site, `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`);
  return (r?.transitions ?? []).filter((x) => x.isAvailable !== false)
    .map((x) => ({
      id: String(x.id),
      name: x.name,
      to: x.to?.name ?? x.name,
      category: x.to?.statusCategory?.key ?? "",
      screen: Boolean(x.hasScreen),
    }));
}

export async function projectVersions(site, key) {
  const project = String(key).replace(/-\d+$/, "");
  const list = await call(site, `/rest/api/3/project/${encodeURIComponent(project)}/versions`);
  return (Array.isArray(list) ? list : [])
    .filter((v) => v && v.id != null && !v.archived)
    .map((v) => ({ id: String(v.id), name: String(v.name ?? v.id), released: Boolean(v.released) }))
    .sort(byName);
}

export async function transitionFields(site, key, id) {
  if (!/^\d+$/.test(String(id))) throw new Error("Invalid transition id.");
  const r = await call(site, `/rest/api/3/issue/${encodeURIComponent(key)}/transitions?expand=transitions.fields&transitionId=${id}`);
  const fields = (r?.transitions ?? []).find((x) => String(x.id) === String(id))?.fields ?? {};
  const need = Object.entries(fields).filter(([, f]) => f?.required);
  const versions = need.some(([, f]) => f.schema?.items === "version" && !(f.allowedValues ?? []).length)
    ? await projectVersions(site, key).catch(() => [])
    : [];
  return need.map(([fid, f]) => {
    const s = f.schema ?? {};
    const multi = s.type === "array";
    const given = (f.allowedValues ?? []).length ? f.allowedValues : s.items === "version" ? versions : [];
    const allowed = given
      .filter((v) => v && v.id != null && v.archived !== true)
      .map((v) => ({ id: String(v.id), name: String(v.name ?? v.value ?? v.id), note: v.released === true ? "released" : "" }));
    const rich = ["description", "environment", "comment"].includes(s.system) || /textarea|richtext/i.test(s.custom ?? "");
    const kind = allowed.length ? "choice" : s.type === "string" && !rich ? "text" : s.type === "number" ? "number" : "other";
    if (kind === "choice") allowed.sort(byName);
    return { id: fid, name: f.name ?? fid, kind, multi, allowed };
  });
}

export function fieldValue(f, picked) {
  if (f.kind === "choice") {
    const ids = [...picked];
    return f.multi ? ids.map((id) => ({ id })) : { id: ids[0] };
  }
  if (f.kind === "number") return Number(picked);
  return String(picked).trim();
}

export async function moveIssue(site, key, id, fields) {
  if (!/^\d+$/.test(String(id))) throw new Error("Invalid transition id.");
  const has = fields && Object.keys(fields).length;
  await call(site, `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`, {
    transition: { id: String(id) },
    ...(has ? { fields } : {}),
  });
  setShared(CHANGED, { site, key, at: Date.now() });
}
