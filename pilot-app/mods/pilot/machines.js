// Runtime machine discovery, remote OS detection, and repository catalog builder.
// Reads `machines()`, `agents()`, `panes()`, and `shared("repo-launcher.cache")`.

import { machines as liveMachines, agents as liveAgents, panes as livePanes, shared, exec, home, readTextFile, window as appWindow } from "herdr";
import * as fs from "fs/promises";
import { normalizeRemote } from "./model.js";
import { parseExcludedMachines, parseJsonMap, detectRepoOsFromSignals } from "./machines-model.js";

const osCache = new Map();
const stackCache = new Map();
let qaSkillDetected = null;
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");

/** Resolve the command template used for QA / Ready to test tasks. */
export async function resolveQaCommandTemplate() {
  const configured = String(shared("pilot.qaCommand") ?? "").trim();
  if (configured) return configured;
  if (qaSkillDetected !== null) return qaSkillDetected ? "/colibri-testar-tarefa {key}" : "";
  const h = norm(home());
  const candidates = [
    `${h}/.claude/skills/colibri-testar-tarefa/SKILL.md`,
    `${h}/.agents/skills/colibri-testar-tarefa/SKILL.md`,
    `${h}/.config/herdr-app/cache/skill-bundles/ColibriAgile/agents-skills/SKILLS/colibri-testar-tarefa/SKILL.md`,
  ];
  for (const p of candidates) {
    const found = await readTextFile(p).then(() => true, () => false);
    if (found) {
      qaSkillDetected = true;
      return "/colibri-testar-tarefa {key}";
    }
  }
  qaSkillDetected = false;
  return "";
}
const baseName = (p) => norm(p).split("/").filter(Boolean).pop() ?? "";
const STACK_FILE_RE = /\.(dpr|dproj|groupproj|dfm|vbp|vbproj|vcxproj|csproj|sln|xcodeproj|xcworkspace)$|(?:^|\/)(package\.json|Cargo\.toml|go\.mod|pyproject\.toml|requirements\.txt)$/i;

async function detectRemoteOs(machineName) {
  if (!machineName) {
    try { return appWindow()?.platform || "windows"; } catch { return "windows"; }
  }
  if (osCache.has(machineName)) return osCache.get(machineName);
  let os = "unknown";
  const r = await exec("sh", ["-c", "uname -s"], { on: machineName, timeout: 4000 }).catch(() => null);
  if (r?.code === 0 && r.stdout) {
    const u = r.stdout.trim();
    if (/^Darwin/i.test(u)) os = "macos";
    else if (/^Linux/i.test(u)) os = "linux";
    else if (/^(MINGW|MSYS|CYGWIN)/i.test(u)) os = "windows";
  }
  if (os === "unknown") {
    const p = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", "[Environment]::OSVersion.Platform"], { on: machineName, timeout: 4000 }).catch(() => null);
    if (p?.code === 0 && /Win32NT/i.test(p.stdout)) os = "windows";
  }
  if (os !== "unknown") osCache.set(machineName, os);
  return os;
}

async function probeLocalRepoStack(localPath, { repoName = "", repoRemote = "", rules = {} } = {}) {
  const key = `${norm(localPath).toLowerCase()}|${JSON.stringify(rules)}`;
  if (stackCache.has(key)) return stackCache.get(key);

  let files = [];
  const r = await exec("git", ["ls-files"], { cwd: localPath, timeout: 4000 }).catch(() => null);
  if (r?.code === 0 && r.stdout) {
    files = r.stdout.split(/\r?\n/).filter((f) => STACK_FILE_RE.test(f));
  } else {
    const entries = await fs.readdir(localPath).catch(() => []);
    files = entries.filter((f) => STACK_FILE_RE.test(f));
  }

  const csprojFiles = files.filter((f) => /\.csproj$/i.test(f)).slice(0, 3);
  const csprojContents = [];
  for (const rel of csprojFiles) {
    const raw = await readTextFile(`${norm(localPath)}/${rel}`).catch(() => null);
    if (raw) csprojContents.push(raw.slice(0, 4096));
  }

  const result = detectRepoOsFromSignals({ files, csprojContents, repoName, repoRemote, rules });
  stackCache.set(key, result);
  return result;
}

/** Collect local repositories from `repo-launcher.cache` and open panes. */
export function buildRepoCatalog() {
  const seen = new Map();
  const add = (p, remote = "", name = "", machine = null, root = "") => {
    const clean = norm(p);
    if (!clean) return;
    const normRem = normalizeRemote(remote);
    const k = normRem || clean.toLowerCase();
    if (!seen.has(k)) {
      seen.set(k, {
        name: name || baseName(clean),
        root: norm(root),
        machine: machine || "local",
        repoRemote: normRem,
        localPath: !machine || machine === "local" ? clean : "",
        machinePaths: {},
      });
    }
    const entry = seen.get(k);
    if (root && !entry.root) entry.root = norm(root);
    if (!machine || machine === "local") {
      if (!entry.localPath) entry.localPath = clean;
      entry.machinePaths.local = clean;
    } else {
      entry.machinePaths[machine] = clean;
    }
  };

  for (const r of shared("repo-launcher.cache")?.repos ?? []) {
    if (typeof r?.path === "string") {
      add(r.path, r.remote || r.repoRemote || "", r.name || "", r.machine || "local", r.root || "");
    }
  }
  for (const p of livePanes() ?? []) {
    if (!p?.cwd) continue;
    const addr = String(p.terminal ?? "");
    const machine = addr.includes("/") ? addr.split("/")[0] : "local";
    add(p.cwd, "", "", machine);
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function countAgentsOn(machineId) {
  let working = 0;
  let total = 0;
  const isLocal = machineId === "local";
  const prefix = `${machineId}/`;
  for (const a of liveAgents() ?? []) {
    const addr = String(a?.address ?? "");
    const match = isLocal ? !addr.includes("/") : addr.startsWith(prefix);
    if (!match) continue;
    total++;
    if (a.status === "working" || a.status === "blocked") working++;
  }
  return { working, total };
}

/** Discover local + online/offline remote Herdr machines with OS & limits. */
export async function discoverMachines(repoCatalog = []) {
  const excludedSet = parseExcludedMachines(shared("pilot.excludedMachines"));
  const defaultCap = Math.max(1, Number(shared("pilot.maxConcurrent")) || 4);
  const limits = parseJsonMap(shared("pilot.machineLimits"));
  const rules = parseJsonMap(shared("pilot.repoOsRules"));
  const localOs = await detectRemoteOs(null);

  const queue = [...(repoCatalog ?? [])];
  const worker = async () => {
    while (queue.length) {
      const repo = queue.shift();
      if (!repo?.localPath) continue;
      const info = await probeLocalRepoStack(repo.localPath, {
        repoName: repo.name || baseName(repo.localPath),
        repoRemote: repo.repoRemote || "",
        rules,
      });
      repo.osRequirement = info.osRequirement;
      repo.stack = info.stack;
      repo.osReason = info.reason;
      repo.machinePaths = { ...(repo.machinePaths ?? {}), local: repo.localPath };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, repoCatalog.length)) }, () => worker()));

  const localAgents = countAgentsOn("local");
  const localLimit = Number(limits.local);
  const list = [{
    id: "local",
    name: "local",
    label: "This machine",
    os: localOs,
    online: true,
    excluded: excludedSet.has("local"),
    workingAgents: localAgents.working,
    totalAgents: localAgents.total,
    limit: Number.isFinite(localLimit) && localLimit > 0 ? Math.round(localLimit) : defaultCap,
  }];

  for (const m of liveMachines() ?? []) {
    if (!m?.name || m.temporary) continue;
    const id = m.name;
    const online = m.layout === "ready";
    const excluded = excludedSet.has(id.toLowerCase());
    const os = online && !excluded ? await detectRemoteOs(id) : (osCache.get(id) ?? "unknown");
    const ag = countAgentsOn(id);
    const mLimit = Number(limits[id]);
    list.push({
      id,
      name: id,
      label: id,
      os,
      online,
      excluded,
      workingAgents: ag.working,
      totalAgents: ag.total,
      limit: Number.isFinite(mLimit) && mLimit > 0 ? Math.round(mLimit) : defaultCap,
    });
  }

  return { machines: list, defaultCap, limits, rules };
}
