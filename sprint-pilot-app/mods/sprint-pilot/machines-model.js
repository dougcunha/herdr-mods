// Pure multi-machine discovery, OS compatibility, and balancing helpers.
// Zero `herdr` imports — unit tested in Node.

const VALID_OS = new Set(["windows", "linux", "macos", "any"]);
const DELPHI_RE = /\.(dpr|dproj|groupproj|dfm)$/i;
const WIN_NATIVE_RE = /\.(vbp|vbproj|vcxproj)$/i;
const CSPROJ_RE = /\.csproj$/i;
const SLN_RE = /\.sln$/i;
const XCODE_RE = /\.(xcodeproj|xcworkspace)(\/|$)/i;
const WIN_TFM_RE = /(net4[0-9]|net35|net20|-windows|<UseWindowsForms>\s*true|<UseWPF>\s*true)/i;

const clonePlan = (plan) => JSON.parse(JSON.stringify(plan ?? { waves: [], workItems: {} }));

/** Parse comma/newline-separated excluded machine names into a lowercase Set. */
export function parseExcludedMachines(raw) {
  const out = new Set();
  for (const part of String(raw ?? "").split(/[,\r\n]+/)) {
    const clean = part.trim().toLowerCase();
    if (clean) out.add(clean);
  }
  return out;
}

/** Parse a JSON object setting safely (returns `{}` on invalid/empty input). */
export function parseJsonMap(raw) {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Parse comma-separated allowed execution providers. */
export function parseAllowedAgents(raw, fallback = "claude") {
  const list = String(raw ?? "")
    .split(/[,\r\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.length ? [...new Set(list)] : [String(fallback || "claude").toLowerCase()];
}

function normalizeOsRule(val) {
  const v = String(val ?? "").trim().toLowerCase();
  if (v === "win" || v === "win32") return "windows";
  if (v === "mac" || v === "darwin" || v === "osx") return "macos";
  if (v === "lnx") return "linux";
  return VALID_OS.has(v) ? v : null;
}

/**
 * Infer `{ osRequirement, stack, reason }` from explicit per-repo rules, repository file names,
 * and sampled `.csproj` contents.
 */
export function detectRepoOsFromSignals({
  files = [],
  csprojContents = [],
  repoName = "",
  repoRemote = "",
  rules = {},
} = {}) {
  const lowRemote = String(repoRemote ?? "").trim().toLowerCase();
  const lowName = String(repoName ?? "").trim().toLowerCase();
  const ruleEntries = Object.entries(rules ?? {});
  for (const [k, v] of ruleEntries) {
    const key = String(k ?? "").trim().toLowerCase();
    if (!key) continue;
    if (key === lowRemote || key === lowName || (lowRemote && lowRemote.endsWith(`/${key}`))) {
      const osReq = normalizeOsRule(v);
      if (osReq) {
        return {
          osRequirement: osReq,
          stack: osReq === "windows" ? "Windows (rule)" : osReq === "macos" ? "macOS (rule)" : osReq === "linux" ? "Linux (rule)" : "Any OS (rule)",
          reason: `Configured rule: ${k} → ${osReq}`,
        };
      }
    }
  }

  const list = (files ?? []).map((f) => String(f ?? "").trim()).filter(Boolean);
  if (list.some((f) => DELPHI_RE.test(f))) {
    return { osRequirement: "windows", stack: "Delphi", reason: "Delphi / Windows project files detected" };
  }
  if (list.some((f) => WIN_NATIVE_RE.test(f))) {
    return { osRequirement: "windows", stack: "C++/VB Windows", reason: "Windows-native project files detected" };
  }
  if ((csprojContents ?? []).some((txt) => WIN_TFM_RE.test(String(txt ?? "")))) {
    return { osRequirement: "windows", stack: ".NET Windows", reason: "Windows-specific .NET target framework detected" };
  }
  if (list.some((f) => CSPROJ_RE.test(f) || SLN_RE.test(f))) {
    return { osRequirement: "any", stack: ".NET", reason: "Cross-platform .NET" };
  }
  if (list.some((f) => XCODE_RE.test(f))) {
    return { osRequirement: "macos", stack: "Xcode", reason: "macOS / Xcode project files detected" };
  }

  const baseNames = new Set(list.map((f) => f.replace(/\\/g, "/").split("/").pop().toLowerCase()));
  if (baseNames.has("package.json")) return { osRequirement: "any", stack: "Node/TS", reason: "Cross-platform Node/TypeScript" };
  if (baseNames.has("cargo.toml")) return { osRequirement: "any", stack: "Rust", reason: "Cross-platform Rust" };
  if (baseNames.has("go.mod")) return { osRequirement: "any", stack: "Go", reason: "Cross-platform Go" };
  if (baseNames.has("pyproject.toml") || baseNames.has("requirements.txt")) {
    return { osRequirement: "any", stack: "Python", reason: "Cross-platform Python" };
  }
  return { osRequirement: "any", stack: "Cross-platform", reason: "No OS-specific markers detected" };
}

function findRepoOnMachineList(machine, repoInfo) {
  const repos = Array.isArray(machine?.repos) ? machine.repos : [];
  const wantRemote = String(repoInfo?.repoRemote ?? "").trim().toLowerCase();
  const wantName = String(repoInfo?.name ?? (wantRemote ? wantRemote.split("/").pop() : "")).trim().toLowerCase();
  if (!wantRemote && !wantName) return null;
  if (wantRemote && wantRemote !== "unassigned") {
    const exact = repos.find((r) => String(r?.repoRemote ?? "").trim().toLowerCase() === wantRemote);
    if (exact) return exact;
  }
  if (wantName && wantName !== "unassigned") {
    return repos.find((r) => String(r?.name ?? "").trim().toLowerCase() === wantName) ?? null;
  }
  return null;
}

/**
 * Evaluate whether `machine` can run a Track for `repoInfo`.
 * Returns `{ compatible, reason, repoPath }`.
 */
export function isMachineCompatible(machine, repoInfo = null) {
  if (!machine) return { compatible: false, reason: "Unknown machine", repoPath: null };
  if (machine.excluded) return { compatible: false, reason: "Excluded in settings", repoPath: null };
  if (!machine.online) return { compatible: false, reason: "Machine is offline", repoPath: null };

  const isUnassigned = !repoInfo?.repoRemote || repoInfo.repoRemote === "unassigned";
  const matchedRepo = isUnassigned ? null : findRepoOnMachineList(machine, repoInfo);
  if (!isUnassigned && !matchedRepo) {
    return { compatible: false, reason: "Repository not found on this machine", repoPath: null };
  }
  const repoPath = matchedRepo?.localPath ?? matchedRepo?.path ?? null;

  const reqOs = String(repoInfo?.osRequirement ?? "any").toLowerCase();
  const machOs = String(machine.os ?? "unknown").toLowerCase();
  if (reqOs && reqOs !== "any" && machOs && machOs !== "unknown" && machOs !== reqOs) {
    return {
      compatible: false,
      reason: `Requires ${reqOs} (${repoInfo?.stack || "OS-specific"}), machine is ${machOs}`,
      repoPath,
    };
  }

  const stackLabel = repoInfo?.stack ? ` · ${repoInfo.stack}` : "";
  return {
    compatible: true,
    reason: `${machOs !== "unknown" ? machOs : "online"}${stackLabel}`,
    repoPath,
  };
}

function repoInfoForTrack(track, repoCatalog = []) {
  const want = String(track?.repoRemote ?? "").trim().toLowerCase();
  if (!want || want === "unassigned") {
    return { repoRemote: "unassigned", name: "unassigned", osRequirement: track?.osRequirement || "any", stack: track?.stack || "" };
  }
  const hit = (repoCatalog ?? []).find((r) => String(r?.repoRemote ?? "").trim().toLowerCase() === want)
    ?? (repoCatalog ?? []).find((r) => String(r?.name ?? "").trim().toLowerCase() === want.split("/").pop());
  if (hit) return hit;
  return {
    repoRemote: track.repoRemote,
    name: want.split("/").pop() || want,
    osRequirement: track?.osRequirement || "any",
    stack: track?.stack || "",
  };
}

function limitForMachine(machine, limits = {}) {
  const raw = limits?.[machine?.id] ?? limits?.[machine?.name] ?? machine?.limit;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 3;
}

/**
 * Evaluate every non-excluded machine for `track` and suggest the best one using:
 *   1. existing live branch/agent affinity,
 *   2. least-loaded compatible online machine (`(workingAgents + waveAssigned) / limit`).
 */
export function suggestMachineForTrack(track, {
  machines = [],
  repoCatalog = [],
  evidenceMap = new Map(),
  assignedLoad = new Map(),
  limits = {},
} = {}) {
  const repoInfo = repoInfoForTrack(track, repoCatalog);
  const nonExcluded = (machines ?? []).filter((m) => m && !m.excluded);

  // Detect live machine affinity from correlated agent addresses (`<machine>/tX` vs bare `tX`).
  const affinity = new Set();
  for (const s of track?.steps ?? []) {
    const ev = evidenceMap?.get?.(s.workItemId);
    for (const a of ev?.agents ?? []) {
      const addr = String(a?.address ?? "");
      if (addr.includes("/")) affinity.add(addr.slice(0, addr.indexOf("/")));
      else if (addr) affinity.add("local");
    }
  }

  const candidates = nonExcluded.map((m) => {
    const check = isMachineCompatible(m, repoInfo);
    const load = (Number(m.workingAgents) || 0) + (Number(assignedLoad.get(m.id)) || 0);
    const limit = limitForMachine(m, limits);
    return {
      id: m.id,
      name: m.name || m.id,
      label: m.label || m.name || m.id,
      os: m.os || "unknown",
      online: Boolean(m.online),
      compatible: check.compatible,
      reason: check.reason,
      repoPath: check.repoPath,
      load,
      limit,
      ratio: load / limit,
      hasAffinity: affinity.has(m.id),
    };
  });

  const usable = candidates.filter((c) => c.compatible && c.online);
  if (!usable.length) {
    return {
      machineId: null,
      reason: repoInfo.osRequirement && repoInfo.osRequirement !== "any"
        ? `No online ${repoInfo.osRequirement} machine has ${repoInfo.name}`
        : "No compatible online machine found",
      repoInfo,
      candidates,
    };
  }

  usable.sort((a, b) => {
    if (a.hasAffinity !== b.hasAffinity) return a.hasAffinity ? -1 : 1;
    const aOver = a.load >= a.limit ? 1 : 0;
    const bOver = b.load >= b.limit ? 1 : 0;
    if (aOver !== bOver) return aOver - bOver;
    if (a.ratio !== b.ratio) return a.ratio - b.ratio;
    if (a.load !== b.load) return a.load - b.load;
    // Slight preference to spread parallel tracks off the default machine when tied.
    if (a.id !== "local" && b.id === "local") return -1;
    if (a.id === "local" && b.id !== "local") return 1;
    return String(a.id).localeCompare(String(b.id));
  });

  const pick = usable[0];
  const machineId = pick.id === "local" ? null : pick.id;
  const reason = pick.hasAffinity
    ? `Active work on ${pick.label} (${pick.os})`
    : `Suggested: ${pick.label} (${pick.os}, load ${pick.load}/${pick.limit}${repoInfo.stack ? ` · ${repoInfo.stack}` : ""})`;
  return { machineId, reason, repoInfo, candidates };
}

/**
 * Assign suggested machines across all Waves of `plan`, balancing parallel Tracks within each Wave
 * and strictly preserving Tracks where `machinePinned === true`.
 */
export function assignSuggestedMachines(plan, { machines = [], repoCatalog = [], evidenceMap = new Map(), limits = {} } = {}) {
  const next = clonePlan(plan);
  if (!next.waves?.length) return next;
  const nonExcluded = (machines ?? []).filter((m) => m && !m.excluded);
  if (!nonExcluded.length) return next;

  for (const w of next.waves ?? []) {
    const waveLoad = new Map();
    // Account for manually pinned tracks first so auto-suggestions balance around them.
    for (const tr of w.tracks ?? []) {
      if (!tr.machinePinned) continue;
      const key = tr.machine || "local";
      waveLoad.set(key, (waveLoad.get(key) || 0) + 1);
      const info = repoInfoForTrack(tr, repoCatalog);
      tr.osRequirement = info.osRequirement || "any";
      tr.stack = info.stack || "";
    }
    for (const tr of w.tracks ?? []) {
      if (tr.machinePinned) continue;
      const res = suggestMachineForTrack(tr, { machines, repoCatalog, evidenceMap, assignedLoad: waveLoad, limits });
      tr.machine = res.machineId;
      tr.machineReason = res.reason;
      tr.osRequirement = res.repoInfo?.osRequirement || "any";
      tr.stack = res.repoInfo?.stack || "";
      const key = tr.machine || "local";
      waveLoad.set(key, (waveLoad.get(key) || 0) + 1);
    }
  }
  return next;
}

/** Manually pin a Track to a specific machine (`"local"` or `null` = local machine). */
export function setTrackMachine(plan, trackId, machineId) {
  const next = clonePlan(plan);
  const normId = !machineId || String(machineId).toLowerCase() === "local" ? null : String(machineId).trim();
  for (const w of next.waves ?? []) {
    const tr = (w.tracks ?? []).find((t) => t.id === trackId);
    if (!tr) continue;
    tr.machine = normId;
    tr.machinePinned = true;
    tr.machineReason = `Pinned manually to ${normId || "local"}`;
    next.updatedAt = new Date().toISOString();
    return next;
  }
  return next;
}

/** Clear manual machine pin on a Track so auto-suggestions can rebalance it. */
export function clearTrackMachinePin(plan, trackId) {
  const next = clonePlan(plan);
  for (const w of next.waves ?? []) {
    const tr = (w.tracks ?? []).find((t) => t.id === trackId);
    if (!tr) continue;
    tr.machinePinned = false;
    next.updatedAt = new Date().toISOString();
    return next;
  }
  return next;
}
