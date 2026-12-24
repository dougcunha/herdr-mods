// The files of the mod in data/db-client: connections.json, workspace.json (open tabs, favorites, saved queries) and
// history.jsonl. Only the helper writes them, so the main window and PowerDock never write over each other.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fail } from "./values.mjs";

const HISTORY_MAX = 2000;
export const ENVIRONMENTS = ["dev", "test", "production"];

export function createStore(dir) {
  const file = (n) => path.join(dir, n);
  const write = (name, value) => {
    const tmp = file(`${name}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file(name));
  };
  /** A file that is not valid JSON is kept as <name>.broken, so the next save does not destroy it. */
  const read = (name, empty) => {
    let text;
    try { text = fs.readFileSync(file(name), "utf8"); } catch { return empty; }
    try { return JSON.parse(text); } catch { fs.renameSync(file(name), file(`${name}.broken`)); return empty; }
  };
  let connections = read("connections.json", { version: 1, list: [] }).list ?? [];
  let workspace = { tabs: [], active: null, favorites: [], queries: [], ...read("workspace.json", {}) };

  return {
    connections: () => connections,
    connection(id) {
      const c = connections.find((x) => x.id === id);
      if (!c) throw fail("The connection does not exist any more.", "NO_CONNECTION");
      return c;
    },
    /** Saves the fields that the driver knows. A password never gets here (see server.mjs). */
    saveConnection(input, driver) {
      const name = String(input.name ?? "").trim();
      if (!name) throw fail("Write a name.");
      if (connections.some((c) => c.id !== input.id && c.name.toLowerCase() === name.toLowerCase())) throw fail(`A connection with the name ${name} exists already.`);
      const values = {};
      for (const f of driver.fields) {
        if (f.type === "password") continue;
        const v = input.values?.[f.id];
        const shown = !f.when || Object.entries(f.when).every(([k, x]) => (input.values?.[k] ?? driver.fields.find((y) => y.id === k)?.default) === x);
        if (f.required && shown && !String(v ?? "").trim()) throw fail(`Write the field ${f.label}.`);
        if (v !== undefined && v !== "") values[f.id] = typeof v === "string" ? v.trim() : v;
      }
      const c = {
        id: input.id || crypto.randomUUID().slice(0, 8), name, driver: driver.id, values,
        environment: ENVIRONMENTS.includes(input.environment) ? input.environment : "dev",
        readOnly: input.readOnly === true, autoCommit: input.autoCommit !== false,
        secret: ["store", "ask", "env", "none"].includes(input.secret) ? input.secret : "none", secretEnv: String(input.secretEnv ?? "").trim(),
      };
      if (c.secret === "env" && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(c.secretEnv)) throw fail("Write the name of the environment variable.");
      const i = connections.findIndex((x) => x.id === c.id);
      connections = i < 0 ? [...connections, c] : connections.with(i, c);
      write("connections.json", { version: 1, list: connections });
      return c;
    },
    deleteConnection(id) {
      connections = connections.filter((c) => c.id !== id);
      workspace = { ...workspace, favorites: workspace.favorites.filter((f) => f.connection !== id) };
      write("connections.json", { version: 1, list: connections });
      write("workspace.json", workspace);
    },
    workspace: () => workspace,
    patchWorkspace(patch) {
      for (const k of ["tabs", "active", "favorites", "queries", "layout"]) if (k in patch) workspace = { ...workspace, [k]: patch[k] };
      write("workspace.json", workspace);
      return workspace;
    },
    addHistory(entry) {
      fs.appendFileSync(file("history.jsonl"), `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      if (Math.random() < 0.02) {
        const lines = fs.readFileSync(file("history.jsonl"), "utf8").trimEnd().split("\n");
        if (lines.length > HISTORY_MAX) fs.writeFileSync(file("history.jsonl"), `${lines.slice(-HISTORY_MAX).join("\n")}\n`, { mode: 0o600 });
      }
    },
    /** The newest entries first, each SQL text once. */
    history({ connection = null, text = "", limit = 200 } = {}) {
      let lines = [];
      try { lines = fs.readFileSync(file("history.jsonl"), "utf8").trimEnd().split("\n"); } catch { return []; }
      const out = [], seen = new Set(), words = text.toLowerCase().split(/\s+/).filter(Boolean);
      for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
        let e;
        try { e = JSON.parse(lines[i]); } catch { continue; }
        const key = `${e.connection}|${e.sql}`, low = e.sql.toLowerCase();
        if (seen.has(key) || (connection && e.connection !== connection) || !words.every((w) => low.includes(w))) continue;
        seen.add(key);
        out.push(e);
      }
      return out;
    },
    clearHistory() { fs.rmSync(file("history.jsonl"), { force: true }); },
  };
}
