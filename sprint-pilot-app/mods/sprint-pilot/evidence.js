// Local Git, GitHub PR, and Herdr agent evidence collector.
// Reads only local repositories (from repo-launcher cache and open local panes).
// Never runs bare `find` (hangs on Windows). Bounded concurrency to stay snappy.

import { exec, readTextFile, shared, panes, spaces, terminals, agents as liveAgents } from "herdr";
import { normalizeRemote, parseJiraTomlComponents, extractIssueKeys } from "./model.js";

const CONCURRENCY = 4;
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const baseName = (p) => norm(p).split("/").filter(Boolean).pop() ?? "";
const isRemoteAddress = (addr) => typeof addr === "string" && addr.includes("/");

async function git(cwd, args, timeout = 8000) {
  const r = await exec("git", args, { cwd, timeout }).catch(() => null);
  return r?.code === 0 ? String(r.stdout ?? "").trim() : "";
}

function parseWorktreePorcelain(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    if (!raw.trim()) {
      if (cur?.path) out.push(cur);
      cur = null;
      continue;
    }
    if (raw.startsWith("worktree ")) cur = { path: norm(raw.slice(9).trim()), branch: "", worktree: true };
    else if (cur && raw.startsWith("branch ")) cur.branch = raw.slice(7).trim().replace(/^refs\/heads\//, "");
  }
  if (cur?.path) out.push(cur);
  return out;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

/** Collect candidate local repository folders from repo-launcher cache and open local panes. */
function candidateFolders() {
  const seen = new Map();
  const add = (p) => {
    const n = norm(p);
    if (!n) return;
    const k = n.toLowerCase();
    if (!seen.has(k)) seen.set(k, n);
  };
  for (const r of shared("repo-launcher.cache")?.repos ?? []) {
    if (r?.machine == null && typeof r?.path === "string") add(r.path);
  }
  for (const p of panes() ?? []) {
    if (p?.cwd && !isRemoteAddress(p.terminal)) add(p.cwd);
  }
  return [...seen.values()];
}

/**
 * Inspect local repositories and live Herdr state to produce:
 *   `{ repoCatalog: [], rawEvidence: { branches, agents, prs, commits } }`
 */
export async function collectEvidence(targetKeys = new Set(), onProgress = null) {
  const folders = candidateFolders();
  const mainRoots = new Map(); // lowercase main root -> path

  await mapLimit(folders, CONCURRENCY, async (cwd) => {
    const common = await git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"], 5000);
    if (!common) return;
    const root = norm(common).replace(/\/\.git$/i, "");
    const key = root.toLowerCase();
    if (root && !mainRoots.has(key)) mainRoots.set(key, root);
  });

  const repoCatalog = [];
  const branches = [];
  const commits = [];
  const prs = [];

  const totalRepos = mainRoots.size;
  let scannedRepos = 0;
  onProgress?.({ done: 0, total: totalRepos, repo: "" });

  await mapLimit([...mainRoots.values()], CONCURRENCY, async (mainPath) => {
    const [remoteRaw, wtRaw, branchRaw, tomlRaw] = await Promise.all([
      git(mainPath, ["remote", "get-url", "origin"]),
      git(mainPath, ["worktree", "list", "--porcelain"]),
      git(mainPath, ["branch", "--format=%(refname:short)"]),
      readTextFile(`${mainPath}/.herdr/jira.toml`).catch(() => null),
    ]);
    const repoRemote = normalizeRemote(remoteRaw);
    const name = baseName(mainPath);
    const componentsFile = tomlRaw ? parseJiraTomlComponents(tomlRaw) : { top: null, byKey: new Map() };
    repoCatalog.push({ localPath: mainPath, repoRemote, name, componentsFile });

    const worktrees = parseWorktreePorcelain(wtRaw);
    const wtBranches = new Set();
    for (const wt of worktrees) {
      if (wt.branch) wtBranches.add(wt.branch);
      const wtKeys = extractIssueKeys(`${wt.branch} ${wt.path}`);
      if (wtKeys.length && (!targetKeys.size || wtKeys.some((k) => targetKeys.has(k)))) {
        branches.push({ repoRemote, localPath: mainPath, path: wt.path, branch: wt.branch, worktree: true });
      }
      // Recent commits on active worktree branches referencing issue keys.
      if (wt.branch && (wtKeys.length || worktrees.length <= 6)) {
        const log = await git(wt.path, ["log", "-n", "20", "--format=%H%x09%s"], 5000);
        for (const line of log.split(/\r?\n/).filter(Boolean)) {
          const [hash, subject] = line.split("\t");
          const cKeys = extractIssueKeys(`${subject} ${wt.branch}`);
          if (cKeys.length && (!targetKeys.size || cKeys.some((k) => targetKeys.has(k)))) {
            commits.push({ repoRemote, branch: wt.branch, hash: (hash ?? "").slice(0, 8), subject: subject ?? "" });
          }
        }
      }
    }

    for (const b of branchRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
      if (wtBranches.has(b)) continue;
      const bKeys = extractIssueKeys(b);
      if (bKeys.length && (!targetKeys.size || bKeys.some((k) => targetKeys.has(k)))) {
        branches.push({ repoRemote, localPath: mainPath, path: "", branch: b, worktree: false });
      }
    }

    // Check open GitHub PRs only when origin is GitHub.
    if (repoRemote.startsWith("github.com/")) {
      const r = await exec(
        "gh",
        ["pr", "list", "--state", "open", "--limit", "30", "--json", "number,title,url,headRefName,isDraft,reviewDecision,mergeable,state"],
        { cwd: mainPath, timeout: 10000 },
      ).catch(() => null);
      if (r?.code === 0 && r.stdout) {
        try {
          const list = JSON.parse(r.stdout);
          for (const pr of Array.isArray(list) ? list : []) {
            const pKeys = extractIssueKeys(`${pr?.headRefName ?? ""} ${pr?.title ?? ""}`);
            if (!targetKeys.size || pKeys.some((k) => targetKeys.has(k))) {
              prs.push({ ...pr, repoRemote });
            }
          }
        } catch { /* ignore malformed gh output */ }
      }
    }

    scannedRepos++;
    onProgress?.({ done: scannedRepos, total: totalRepos, repo: name });
  });

  // Live Herdr agent terminals across local spaces.
  const tabMeta = new Map();
  for (const sp of spaces() ?? []) {
    for (const tab of sp?.tabs ?? []) {
      if (tab?.id) tabMeta.set(tab.id, { spaceId: sp.id, spaceName: sp.name ?? "", tabName: tab.name ?? "" });
    }
  }
  const paneList = panes() ?? [];
  const paneByAddr = new Map(paneList.filter((p) => p?.terminal).map((p) => [p.terminal, p]));
  const termMap = new Map((terminals() ?? []).map((t) => [t.address, t]));
  const seenAddr = new Set();
  const agents = [];

  for (const a of liveAgents() ?? []) {
    if (!a?.address || isRemoteAddress(a.address)) continue;
    const p = paneByAddr.get(a.address);
    seenAddr.add(a.address);
    agents.push({
      address: a.address,
      pane: a.pane ?? p?.pane ?? null,
      space: a.space ?? null,
      spaceName: a.space_name ?? "",
      tabName: a.tab_name ?? "",
      cwd: norm(p?.cwd ?? ""),
      branch: p?.branch ?? "",
      title: a.title ?? p?.title ?? "",
      status: a.status,
    });
  }

  for (const p of paneList) {
    if (!p?.terminal || isRemoteAddress(p.terminal) || seenAddr.has(p.terminal)) continue;
    const t = termMap.get(p.terminal);
    const status = p.status ?? t?.status ?? null;
    if (!status) continue;
    const meta = p.tab ? tabMeta.get(p.tab) : null;
    agents.push({
      address: p.terminal,
      pane: p.pane,
      space: meta?.spaceId ?? null,
      spaceName: meta?.spaceName ?? "",
      tabName: meta?.tabName ?? "",
      cwd: norm(p.cwd ?? ""),
      branch: p.branch ?? "",
      title: p.title ?? t?.title ?? "",
      status,
    });
  }

  return { repoCatalog, rawEvidence: { branches, agents, prs, commits } };
}
