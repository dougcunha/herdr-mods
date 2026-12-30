// Grouping, nesting, sorting and search over listed issues. Pure: no herdr or network.

const GROUPS = [["high", "High"], ["medium", "Medium"], ["low", "Low"], ["none", "No priority"]];
const STATUS_CATEGORY_ORDER = { indeterminate: 0, new: 1, done: 2 };
const SPRINT_ORDER = { active: 0, future: 1, closed: 2 };

function priority(issue) {
  const name = issue.fields.priority?.name?.toLowerCase() ?? "";
  if (name === "highest" || name === "high" || name === "blocker" || name === "critical") return "high";
  if (name === "medium" || name === "major") return "medium";
  if (name === "low" || name === "lowest" || name === "minor" || name === "trivial") return "low";
  return "none";
}

function parseKey(key) {
  const s = String(key ?? "");
  const jira = /^([A-Za-z][A-Za-z0-9_]*)-(\d+)$/.exec(s);
  if (jira) return [jira[1], Number(jira[2])];
  const gh = /^#(\d+)$/.exec(s);
  if (gh) return ["#", Number(gh[1])];
  return [s, NaN];
}

function compareKey(a, b) {
  const [ap, an] = parseKey(a.key);
  const [bp, bn] = parseKey(b.key);
  const prefixCmp = ap.localeCompare(bp);
  if (prefixCmp !== 0) return prefixCmp;
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
  return String(a.key ?? "").localeCompare(String(b.key ?? ""));
}

const rankOf = (i) => (typeof i.rank === "string" && i.rank ? i.rank : null);
const updatedOf = (i) => { const t = Date.parse(i.fields?.updated); return Number.isFinite(t) ? t : null; };

// An issue without the value goes last in both directions.
function compareValue(a, b, sign) {
  if (a === null || b === null) return (a === null) - (b === null);
  return a < b ? -sign : a > b ? sign : 0;
}

function makeComparator(sortBy, sortDir, indexOf) {
  if (!sortBy) return null;
  const dir = sortDir ?? (sortBy === "updated" ? "desc" : "asc");
  const sign = dir === "desc" ? -1 : 1;
  return (a, b) => {
    let cmp = 0;
    if (sortBy === "key") cmp = compareKey(a, b) * sign;
    else if (sortBy === "rank") cmp = compareValue(rankOf(a), rankOf(b), sign);
    else if (sortBy === "updated") cmp = compareValue(updatedOf(a), updatedOf(b), sign);
    return cmp || (indexOf.get(a.key) ?? 0) - (indexOf.get(b.key) ?? 0);
  };
}

// The text search looks in, built once per load: { raw, lower }.
export function haystack(issue) {
  const f = issue.fields;
  const raw = `${issue.key} ${f.summary} ${f.status?.name ?? ""} ${f.assignee?.displayName ?? ""} ${(f.labels ?? []).join(" ")} ${f.issuetype?.name ?? ""}${issue.reopened ? " reopened" : ""}`;
  return { raw, lower: raw.toLowerCase() };
}

// Every typed word must match somewhere; a word with a capital matches case-sensitively.
export const words = (query) => query.split(/\s+/).filter(Boolean);
export const matches = (hay, ws) => ws.every((w) => (/[A-Z]/.test(w) ? hay.raw : hay.lower).includes(w));

// The versions of an issue: { name, released, date }. A list stored before the dates were kept has only names.
const versionsOf = (i) => i.versions ?? (i.fields.fixVersions ?? []).map((name) => ({ name, released: false, date: null }));

// What ships next comes first: open versions by release date, then open ones without a date, then released ones.
function compareVersion(a, b) {
  return (a.released - b.released) || compareValue(a.date ?? null, b.date ?? null, 1)
    || a.name.localeCompare(b.name, undefined, { numeric: true });
}

// Groups by priority (with parent/child nesting, `groupBy: "epic"`), by status (`"status"`),
// by fix version (`"version"`: an issue shows once, under its version that ships next),
// or as a flat list (`"none"`), optionally sorted inside each group (`sortBy`, `sortDir`).
// `isCollapsed(issue)` (optional): when true for a parent, its descendants are omitted
// and the parent row reports `hidden` (the number of hidden descendants).
// Also by sprint (`"sprint"`: open, future, closed, none) and by assignee (`"assignee"`: by name, none last).
// A group by status, version, sprint or assignee is a root node with its issues one level down: `isCollapsed`
// gets its `node` ({ node: true, key }) too, and a collapsed group has no rows.
export function rows(issues, keep, order, isCollapsed = () => false, opts = {}) {
  const { groupBy = "epic", sortBy = null, sortDir = null } = opts ?? {};
  const indexOf = new Map(issues.map((i, idx) => [i.key, idx]));
  const cmp = makeComparator(sortBy, sortDir, indexOf);
  const rooted = ({ list, ...group }) => {
    if (cmp) list.sort(cmp);
    const node = { node: true, key: `node-${group.id}` };
    const collapsed = Boolean(isCollapsed(node));
    return {
      ...group, node, collapsed, total: list.length,
      rows: collapsed ? [] : list.map((i) => ({ issue: i, depth: 1, hasKids: false, collapsed: false, hidden: 0, parent: node.key })),
    };
  };

  if (groupBy === "none") {
    const list = issues.filter((i) => !i.parentOnly && keep(i));
    if (cmp) list.sort(cmp);
    if (!list.length) return [];
    return [{
      id: "all",
      label: null,
      hideHeader: true,
      total: list.length,
      rows: list.map((i) => ({ issue: i, depth: 0, hasKids: false, collapsed: false, hidden: 0, parent: null })),
    }];
  }

  if (groupBy === "status") {
    const list = issues.filter((i) => !i.parentOnly && keep(i));
    const buckets = new Map();
    for (const i of list) {
      const name = i.fields.status?.name || "No status";
      const category = i.fields.status?.statusCategory?.key ?? "";
      let bucket = buckets.get(name);
      if (!bucket) {
        bucket = { name, category, list: [] };
        buckets.set(name, bucket);
      }
      bucket.list.push(i);
    }
    const ordered = [...buckets.values()].sort((a, b) => {
      const ac = STATUS_CATEGORY_ORDER[a.category] ?? 3;
      const bc = STATUS_CATEGORY_ORDER[b.category] ?? 3;
      if (ac !== bc) return ac - bc;
      return a.name.localeCompare(b.name);
    });
    return ordered.map((b) => rooted({ kind: "status", id: `status-${b.name}`, label: b.name, category: b.category, list: b.list }));
  }

  if (groupBy === "version") {
    const list = issues.filter((i) => !i.parentOnly && keep(i));
    // One entry per name: 2 linked projects can have a version with the same name.
    const versions = new Map();
    for (const v of list.flatMap(versionsOf)) {
      const known = versions.get(v.name);
      if (!known || compareVersion(v, known) < 0) versions.set(v.name, v);
    }
    const ordered = [...versions.values()].sort(compareVersion);
    const place = new Map(ordered.map((v, idx) => [v.name, idx]));
    const buckets = ordered.map((v) => ({ kind: "version", id: `version-${v.name}`, label: v.name, released: v.released, date: v.date, list: [] }));
    const without = { kind: "version", id: "no-version", label: "No fix version", released: false, date: null, list: [] };
    for (const i of list) {
      const at = Math.min(...versionsOf(i).map((v) => place.get(v.name)));
      (buckets[at] ?? without).list.push(i);
    }
    return [...buckets, without].filter((b) => b.list.length).map(rooted);
  }

  if (groupBy === "sprint" || groupBy === "assignee") {
    const buckets = new Map();
    for (const i of issues) {
      if (i.parentOnly || !keep(i)) continue;
      const own = groupBy === "sprint" ? i.sprint : i.fields.assignee;
      const name = groupBy === "sprint" ? own?.name : own?.displayName;
      // By id: 2 boards can have a sprint with the same name, and 2 people can have the same name.
      const id = name ? `${groupBy}-${(groupBy === "sprint" ? own.id : own.accountId) ?? name}` : `no-${groupBy}`;
      if (!buckets.has(id)) {
        buckets.set(id, {
          kind: groupBy, id, label: name || (groupBy === "sprint" ? "No sprint" : "Unassigned"), none: !name,
          ...(groupBy === "sprint" ? { state: own?.state ?? null, start: own?.start ?? null } : {}), list: [],
        });
      }
      buckets.get(id).list.push(i);
    }
    return [...buckets.values()].sort((a, b) => (a.none - b.none)
      || (SPRINT_ORDER[a.state] ?? 3) - (SPRINT_ORDER[b.state] ?? 3)
      || compareValue(a.start ?? null, b.start ?? null, a.state === "closed" ? -1 : 1)
      || a.label.localeCompare(b.label, undefined, { numeric: true })).map(rooted);
  }

  const byKey = new Map(issues.map((i) => [i.key, i]));
  const shown = new Set(issues.filter(keep).map((i) => i.key));
  const queue = [...shown];
  while (queue.length) {
    const parent = byKey.get(queue.pop())?.fields.parent?.key;
    if (parent && byKey.has(parent) && !shown.has(parent)) { shown.add(parent); queue.push(parent); }
  }
  return (order === "backlog" ? [["backlog", "Backlog"]] : GROUPS).map(([id, label]) => {
    const list = issues.filter((i) => shown.has(i.key) && (id === "backlog" || priority(i) === id));
    const inGroup = new Set(list.map((i) => i.key));
    const children = new Map();
    for (const i of list) {
      const parent = i.fields.parent?.key;
      if (parent && inGroup.has(parent)) children.set(parent, [...(children.get(parent) ?? []), i]);
    }
    if (cmp) {
      for (const kids of children.values()) kids.sort(cmp);
    }
    const countKids = (key, seen = new Set()) => {
      if (seen.has(key)) return 0;
      seen.add(key);
      let n = 0;
      for (const c of children.get(key) ?? []) n += 1 + countKids(c.key, seen);
      return n;
    };
    const out = [];
    const walked = new Set();
    const walk = (i, depth, parent) => {
      if (walked.has(i.key)) return;
      walked.add(i.key);
      const kids = children.get(i.key) ?? [];
      const hasKids = kids.length > 0;
      const collapsed = hasKids && Boolean(isCollapsed(i));
      const hidden = collapsed ? countKids(i.key) : 0;
      out.push({ issue: i, depth, hasKids, collapsed, hidden, parent });
      if (!collapsed) for (const c of kids) walk(c, depth + 1, i.key);
    };
    const roots = list.filter((i) => !(i.fields.parent?.key && inGroup.has(i.fields.parent.key)));
    if (cmp) roots.sort(cmp);
    for (const i of roots) walk(i, 0, null);
    return { id, label, total: list.length, rows: out };
  }).filter((g) => g.rows.length);
}

export function ago(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = (Date.now() - t) / 1000;
  return d < 3600 ? `${Math.max(1, Math.round(d / 60))}m` : d < 86400 ? `${Math.round(d / 3600)}h` : d < 86400 * 60 ? `${Math.round(d / 86400)}d` : `${Math.round(d / 86400 / 30)}mo`;
}

export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0").slice(0, 6);
}
