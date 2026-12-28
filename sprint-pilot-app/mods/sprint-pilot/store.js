// Portable Semantic Checkpoint store and strictly-local Volatile Machine Binding store.
// Follows daily-log-app/mods/daily-log/store.js patterns (safe on Windows junctions & PowerDock).

import { shared, exec, appHome, home, readTextFile, writeTextFile, window as appWindow } from "herdr";
import * as fs from "fs/promises";

const MOD = "sprint-pilot";
const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const isWindows = () => { try { return appWindow().platform === "windows"; } catch { return false; } };

/** Portable plans directory (configurable via `sprint-pilot.plansDir`). */
export function plansDir() {
  const configured = shared("sprint-pilot.plansDir");
  if (typeof configured === "string" && configured.trim()) {
    return slash(configured.trim().replace(/^~(?=$|[\\/])/, home()));
  }
  return `${slash(appHome())}/data/${MOD}/plans`;
}

/** Local-only bindings directory (never synced across machines). */
export const bindingsDir = () => `${slash(appHome())}/data/${MOD}/bindings`;

export const planPath = (planId) => `${plansDir()}/${safeId(planId)}.json`;
export const bindingPath = (planId) => `${bindingsDir()}/${safeId(planId)}.json`;
export const localStatePath = () => `${slash(appHome())}/data/${MOD}/local-state.json`;
export const slackCachePath = () => `${slash(appHome())}/data/${MOD}/slack-cache.json`;
const safeId = (id) => String(id ?? "default").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "default";

export async function makeFolder(dir) {
  const appPrefix = slash(appHome()).toLowerCase() + "/";
  if (slash(dir).toLowerCase().startsWith(appPrefix)) {
    await fs.mkdir(dir, { recursive: true }).catch(() => {});
    return;
  }
  if (isWindows()) {
    const quoted = `'${dir.replace(/'/g, "''")}'`;
    const r = await exec("pwsh", ["-NoProfile", "-NonInteractive", "-Command", `New-Item -ItemType Directory -Force -Path ${quoted} | Out-Null`]);
    if (r.code !== 0) throw new Error((r.stderr || `Could not create ${dir}`).trim().split("\n")[0]);
  } else {
    const r = await exec("mkdir", ["-p", dir]);
    if (r.code !== 0) throw new Error((r.stderr || `Could not create ${dir}`).trim().split("\n")[0]);
  }
}

export async function ensurePlansDir() {
  await makeFolder(plansDir());
}

async function writeJson(path, value) {
  await makeFolder(path.slice(0, path.lastIndexOf("/")));
  const before = await readTextFile(path).catch(() => null);
  await writeTextFile(path, JSON.stringify(value, null, 2) + "\n", before);
}

async function readJson(path) {
  const raw = await readTextFile(path).catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Strip any accidental volatile local fields before persisting a portable checkpoint. */
function sanitizePlan(plan) {
  const copy = JSON.parse(JSON.stringify(plan));
  for (const w of copy.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      delete tr.localRepoPath;
      delete tr.worktreePath;
      delete tr.spaceId;
      for (const s of tr.steps ?? []) {
        delete s.tabId;
        delete s.terminalAddress;
      }
    }
  }
  return copy;
}

export async function loadPlan(planId) {
  return await readJson(planPath(planId));
}

export async function savePlan(plan) {
  if (!plan?.planId) throw new Error("Plan is missing planId.");
  await writeJson(planPath(plan.planId), sanitizePlan(plan));
}

/** List saved portable plans from `plansDir()`, newest first (best-effort). */
export async function listSavedPlans() {
  const dir = plansDir();
  let files = [];
  try {
    files = (await fs.readdir(dir)).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
  const out = [];
  for (const name of files) {
    const data = await readJson(`${dir}/${name}`);
    if (!data?.planId) continue;
    out.push({
      planId: data.planId,
      title: data.title || data.planId,
      updatedAt: data.updatedAt || "",
      updatedByMachine: data.updatedByMachine || "local",
      pausedAt: data.pausedAt || null,
    });
  }
  out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return out;
}

export async function loadBinding(planId) {
  const b = await readJson(bindingPath(planId));
  return b && typeof b === "object" ? b : { planId, machineId: "local", orchestrator: null, tracks: {}, steps: {} };
}

export async function saveBinding(binding) {
  if (!binding?.planId) return;
  await writeJson(bindingPath(binding.planId), binding);
}

/** Local UI/Slack state (snoozes, handled timestamps, links, ad-hoc WorkItems). Strictly local. */
export async function loadLocalState() {
  const s = await readJson(localStatePath());
  return {
    slack: s?.slack && typeof s.slack === "object" && !Array.isArray(s.slack) ? s.slack : {},
    adhoc: Array.isArray(s?.adhoc) ? s.adhoc : [],
  };
}

export async function saveLocalState(state) {
  await writeJson(localStatePath(), {
    slack: state?.slack && typeof state.slack === "object" ? state.slack : {},
    adhoc: Array.isArray(state?.adhoc) ? state.adhoc : [],
  });
}

/** Cached Slack items & auth metadata populated by the status runner or dialog. Never stores tokens. */
export async function loadSlackCache() {
  const c = await readJson(slackCachePath());
  if (!c || typeof c !== "object") return { updatedAt: 0, items: [], auth: null, error: "" };
  return {
    updatedAt: Number(c.updatedAt) || 0,
    items: Array.isArray(c.items) ? c.items : [],
    auth: c.auth && typeof c.auth === "object" ? c.auth : null,
    error: String(c.error ?? ""),
  };
}

export async function saveSlackCache(cache) {
  await writeJson(slackCachePath(), {
    updatedAt: Number(cache?.updatedAt) || Date.now(),
    items: Array.isArray(cache?.items) ? cache.items : [],
    auth: cache?.auth && typeof cache.auth === "object" ? cache.auth : null,
    error: String(cache?.error ?? ""),
  });
}
