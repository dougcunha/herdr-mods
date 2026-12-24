// Driver plugins: read a folder or a Git repository, install it in data/db-client/plugins/<id>, turn it on or off,
// update it and remove it. Until the person confirms, nothing of a plugin runs: `inspect` reads only plugin.json.

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONTRACT, npmInstall } from "./drivers.mjs";
import { fail } from "./values.mjs";

const git = (args) => new Promise((resolve, reject) => execFile("git", args, { timeout: 120_000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
  (e, out, err) => (e ? reject(fail(`git: ${String(err || e.message).trim().slice(-300)}`)) : resolve(out.trim()))));
const isUrl = (s) => /^(https:\/\/|ssh:\/\/|git@[\w.-]+:)/i.test(s);

/** plugin.json of a folder, checked: { id, name, version, description, contract, packages }. */
export function readManifest(folder) {
  let m;
  try { m = JSON.parse(fs.readFileSync(path.join(folder, "plugin.json"), "utf8")); } catch (e) { throw fail(e.code === "ENOENT" ? "The folder has no plugin.json." : `plugin.json is not valid: ${e.message}`); }
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(m.id ?? "")) throw fail("plugin.json: id must have 2 to 31 lower case letters, digits or hyphens.");
  if (typeof m.name !== "string" || !m.name) throw fail("plugin.json has no name.");
  if (m.contract !== CONTRACT) throw fail(`The plugin is for contract ${m.contract}. This version of the mod uses contract ${CONTRACT}.`);
  if (!fs.existsSync(path.join(folder, "driver.mjs"))) throw fail("The folder has no driver.mjs.");
  const packages = m.packages ?? {};
  for (const [n, v] of Object.entries(packages)) {
    // Only versions of the npm registry: a URL or a file here would hide where the code comes from.
    if (!/^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/.test(n) || typeof v !== "string" || !/^[\^~]?\d+(\.\d+){0,2}[\w.+-]*$/.test(v)) throw fail(`plugin.json: the package ${n} needs a version such as ^1.2.3.`);
  }
  return { id: m.id, name: m.name, version: String(m.version ?? ""), description: String(m.description ?? ""), contract: m.contract, packages };
}

export function createPlugins({ dir, drivers }) {
  const staging = path.join(dir, "staging"), waiting = new Map(); // token -> { folder, manifest, source, commit }
  fs.rmSync(staging, { recursive: true, force: true });

  async function stage(source) {
    source = String(source ?? "").trim();
    if (!source) throw fail("Write a folder or a Git URL.");
    const token = crypto.randomUUID(), to = path.join(staging, token);
    fs.mkdirSync(staging, { recursive: true });
    let commit = null;
    try {
      if (isUrl(source)) { await git(["clone", "--quiet", "--depth", "1", "--", source, to]); commit = await git(["-C", to, "rev-parse", "HEAD"]); } else {
        const from = path.resolve(source.replace(/^~(?=[\\/]|$)/, os.homedir()));
        if (!fs.existsSync(from)) throw fail(`${from} does not exist.`);
        readManifest(from);
        fs.cpSync(from, to, { recursive: true, filter: (f) => !["node_modules", ".git"].includes(path.basename(f)) });
        source = from;
      }
      const manifest = readManifest(to);
      if (drivers.builtIn.some((d) => d.id === manifest.id)) throw fail(`${manifest.id} is the id of a driver of the mod.`);
      waiting.set(token, { folder: to, manifest, source, commit });
      return { token, ...manifest, source, commit, installed: Boolean(drivers.state()[manifest.id]) };
    } catch (e) { fs.rmSync(to, { recursive: true, force: true }); throw e; }
  }

  return {
    /** The list for the PowerMods settings: the drivers of the mod and the plugins. */
    "plugins.list": () => [
      ...drivers.builtIn.map((d) => ({ id: d.id, name: d.name, version: "", description: "", builtIn: true, enabled: drivers.state()[d.id]?.enabled !== false, problem: null, source: "" })),
      ...Object.entries(drivers.state()).filter(([id]) => !drivers.builtIn.some((d) => d.id === id)).map(([id, p]) => ({ id, name: p.name, version: p.version, description: p.description, builtIn: false, enabled: p.enabled, problem: p.enabled ? drivers.problem(id) : null, source: p.source, commit: p.commit })),
    ],
    "plugins.inspect": ({ source }) => stage(source),
    "plugins.discard": ({ token }) => { const w = waiting.get(token); waiting.delete(token); if (w) fs.rmSync(w.folder, { recursive: true, force: true }); },
    /** Installs what `inspect` showed. A new plugin starts turned off; an update keeps the switch. */
    async "plugins.install"({ token }) {
      const w = waiting.get(token);
      if (!w) throw fail("Read the plugin again.");
      waiting.delete(token);
      const { manifest: m } = w, to = path.join(drivers.plugins, m.id), old = drivers.state()[m.id];
      try {
        if (Object.keys(m.packages).length) await npmInstall(w.folder, Object.entries(m.packages).map(([n, v]) => `${n}@${v}`));
        fs.mkdirSync(drivers.plugins, { recursive: true });
        fs.rmSync(to, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        fs.renameSync(w.folder, to);
      } catch (e) { fs.rmSync(w.folder, { recursive: true, force: true }); throw e; }
      drivers.state()[m.id] = { name: m.name, version: m.version, description: m.description, source: w.source, commit: w.commit, enabled: old?.enabled === true };
      drivers.saveState();
      if (old?.enabled) await drivers.loadPlugin(m.id);
      return { id: m.id };
    },
    async "plugins.enable"({ id, enabled }) {
      const state = drivers.state(), own = drivers.builtIn.some((d) => d.id === id);
      if (!own && !state[id]) throw fail("The plugin is not installed.");
      state[id] = { ...state[id], enabled };
      drivers.saveState();
      if (!own) { if (enabled) await drivers.loadPlugin(id); else drivers.unload(id); }
      return { problem: own ? null : drivers.problem(id) };
    },
    "plugins.remove": ({ id }) => {
      if (!drivers.state()[id] || drivers.builtIn.some((d) => d.id === id)) throw fail("The plugin is not installed.");
      drivers.unload(id);
      delete drivers.state()[id];
      drivers.saveState();
      fs.rmSync(path.join(drivers.plugins, id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
