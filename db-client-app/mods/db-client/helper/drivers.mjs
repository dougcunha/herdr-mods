// The drivers: the 3 of the mod, and the plugins in data/db-client/plugins/<id>. A plugin that is off is not loaded.

import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fail } from "./values.mjs";
import sqlserver from "./drivers/sqlserver.mjs";
import postgres from "./drivers/postgres.mjs";
import sqlite from "./drivers/sqlite.mjs";

export const CONTRACT = 1;
const BUILT_IN = [sqlserver, postgres, sqlite];
const NEEDED = ["connect", "databases", "objects", "columns", "table", "source"];

/** What is wrong with a driver module, or null. */
export function checkContract(d) {
  if (!d || typeof d !== "object") return "driver.mjs has no default export.";
  if (d.contract !== CONTRACT) return `The driver is for contract ${d.contract}. This version of the mod uses contract ${CONTRACT}.`;
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(d.id ?? "")) return "The id must have 2 to 31 lower case letters, digits or hyphens.";
  if (typeof d.name !== "string" || !d.name) return "The driver has no name.";
  if (!Array.isArray(d.fields) || !d.fields.every((f) => f && typeof f.id === "string" && typeof f.label === "string")) return "The driver has no valid list of fields.";
  if (!Array.isArray(d.dialect?.quote) || !d.dialect.tx?.begin || !["limit", "fetch"].includes(d.dialect.paging)) return "The dialect needs quote, paging and tx.";
  const missing = NEEDED.filter((f) => typeof d[f] !== "function");
  return missing.length ? `The driver has no ${missing.join(", ")}.` : null;
}

/** npm in `folder`. The packages of a driver do not run their install scripts. */
export function npmInstall(folder, args = []) {
  fs.mkdirSync(folder, { recursive: true });
  if (!fs.existsSync(path.join(folder, "package.json"))) fs.writeFileSync(path.join(folder, "package.json"), '{ "private": true }\n');
  const npm = [path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"), path.join(path.dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js")].find((f) => fs.existsSync(f));
  const rest = ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--omit=dev", ...args];
  return new Promise((resolve, reject) => execFile(npm ? process.execPath : process.platform === "win32" ? "npm.cmd" : "npm", npm ? [npm, ...rest] : rest,
    { cwd: folder, timeout: 300_000, windowsHide: true, maxBuffer: 1 << 24, shell: !npm && process.platform === "win32" },
    (e, _out, err) => (e ? reject(fail(`npm could not install the packages: ${String(err || e.message).trim().slice(-600)}`, "NPM")) : resolve())));
}

export function createDrivers(dir) {
  const packages = path.join(dir, "packages"), plugins = path.join(dir, "plugins"), stateFile = path.join(dir, "plugins.json");
  const loaded = new Map(), problems = new Map(), installing = new Map();
  let state = {};
  try { state = JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch { /* No plugin was added yet. */ }
  const saveState = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  const folderOf = (id) => (BUILT_IN.some((d) => d.id === id) ? packages : path.join(plugins, id));

  async function loadPlugin(id) {
    try {
      const file = path.join(plugins, id, "driver.mjs");
      const d = (await import(`${pathToFileURL(file).href}?v=${fs.statSync(file).mtimeMs}`)).default, bad = checkContract(d) ?? (d.id !== id ? `The id of the driver is ${d.id}, not ${id}.` : null);
      if (bad) throw fail(bad);
      loaded.set(id, d);
      problems.delete(id);
    } catch (e) { loaded.delete(id); problems.set(id, e.message); }
  }
  const has = (folder, name) => fs.existsSync(path.join(folder, "node_modules", name, "package.json"));
  const all = () => [...BUILT_IN.filter((d) => state[d.id]?.enabled !== false), ...loaded.values()];

  return {
    plugins, state: () => state, saveState, loadPlugin, folderOf, builtIn: BUILT_IN,
    unload: (id) => { loaded.delete(id); problems.delete(id); },
    problem: (id) => problems.get(id) ?? null,
    async start() { for (const [id, p] of Object.entries(state)) if (p.enabled && !BUILT_IN.some((d) => d.id === id)) await loadPlugin(id); },
    all,
    get(id) {
      const d = all().find((x) => x.id === id);
      if (!d) throw fail(`The driver ${id} is not installed, or it is turned off in PowerMods.`, "NO_DRIVER");
      return d;
    },
    ready: (d) => Object.keys(d.packages ?? {}).every((name) => has(folderOf(d.id), name)),
    /** Installs the packages of a driver, once at a time. */
    install(d) {
      if (installing.has(d.id)) return installing.get(d.id);
      const p = npmInstall(folderOf(d.id), Object.entries(d.packages ?? {}).map(([n, v]) => `${n}@${v}`)).finally(() => installing.delete(d.id));
      installing.set(d.id, p);
      return p;
    },
    /** The `load` function of a driver: a package of its own folder. */
    loader: (d) => async (name) => {
      const folder = folderOf(d.id);
      if (!has(folder, name)) throw fail(`The package ${name} is not installed.`, "NO_PACKAGE");
      try { return createRequire(path.join(folder, "package.json"))(name); } catch (e) { throw fail(`${name} does not work on this computer: ${e.message}`, "NO_PACKAGE"); }
    },
  };
}
