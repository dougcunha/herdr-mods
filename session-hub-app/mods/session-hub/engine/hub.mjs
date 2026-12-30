// The command that the mod starts with Node on this computer: node hub.mjs <action> <request as JSON>
//   refresh: { dir, machine }            -> { read, removed, deleted, errors }    machine null: this computer
//   search:  { dir, filter }             -> { rows, total, agents, tags, machines: { "<name>": read_at } }
//   text:    { dir, key }                -> { texts }
//   mark:    { dir, key, patch }         -> { mark }
//   folder:  { dir, path }               -> { exists }      a folder of this computer
//   export:  { dir, key }                -> { file }        for the handoff of a session that its machine cannot give
// It prints one line of JSON. On a problem that line is { error } and the exit code is 1.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { conversation, exportSession, keptKeys, keyOf, knownOf, loadMarks, open, search, setMark, store } from "./index.mjs";
import { scan } from "./scan.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const REMOTE_DIR = ".herdr/session-hub";
const REMOTE_TIMEOUT_MS = 5 * 60000;

/** The saved handoffs of the handoff mod: Map of session key -> number. */
function savedHandoffs(dir) {
  const out = new Map();
  try {
    for (const i of JSON.parse(readFileSync(join(dir, "..", "handoff", "index.json"), "utf8")).items) {
      if (!i.saved) continue;
      const key = keyOf(i.machine, i.agent, i.session);
      out.set(key, (out.get(key) ?? 0) + 1);
    }
  } catch { /* the handoff mod is not there, or it has no handoff yet */ }
  return out;
}

/** hc, also when it is not on the PATH (the folder of its installer on Windows). */
function hcProgram() {
  const installed = join(process.env.LOCALAPPDATA ?? "", "Programs", "herdr-core", "hc.exe");
  return process.platform === "win32" && existsSync(installed) ? installed : "hc";
}

function hc(args, input = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(hcProgram(), args, { windowsHide: true });
    const out = [];
    let err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("no answer in 5 minutes")); }, REMOTE_TIMEOUT_MS);
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.setEncoding("utf8").on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      const text = Buffer.concat(out).toString("utf8");
      if (code === 0) return resolve(text);
      const said = (err || text).trim();
      let message = said.split("\n").pop();
      try { message = JSON.parse(said).error.message; } catch { /* not the error of hc */ }
      reject(new Error(message || `hc ended with code ${code}`));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });
}

async function scanRemote(machine, known) {
  for (const f of ["scan.mjs", "readers.mjs"]) await hc(["file", "write", "--on", machine, `${REMOTE_DIR}/${f}`], readFileSync(join(here, f)));
  await hc(["file", "write", "--on", machine, `${REMOTE_DIR}/request.json`], JSON.stringify({ known }));
  let text;
  try { text = await hc(["exec", "--on", machine, "node", "--no-warnings", `${REMOTE_DIR}/scan.mjs`, `${REMOTE_DIR}/request.json`]); }
  catch (e) { throw new Error(/not found|cannot find|no such file|não encontrado/i.test(e.message) ? "needs Node 22.5+" : e.message); }
  return JSON.parse(text);
}

export async function run(action, request) {
  const { dir } = request;
  if (action === "mark") return { mark: setMark(dir, request.key, request.patch) };
  if (action === "folder") return { exists: statSync(request.path, { throwIfNoEntry: false })?.isDirectory() ?? false };
  const db = open(dir);
  try {
    switch (action) {
      case "refresh": {
        const known = knownOf(db, request.machine);
        const found = request.machine ? await scanRemote(request.machine, known) : await scan({ known, home: request.home });
        const keep = new Set([...keptKeys(loadMarks(dir)), ...savedHandoffs(dir).keys()]);
        return { ...store(db, request.machine, found, keep), errors: found.errors };
      }
      case "search": {
        const machines = Object.fromEntries(db.prepare("select name, read_at from machines").all().map((m) => [m.name, m.read_at]));
        return { ...search(db, loadMarks(dir), savedHandoffs(dir), request.filter), machines };
      }
      case "text": return { texts: conversation(db, request.key) ?? [] };
      case "export": {
        const session = exportSession(db, request.key), file = join(dir, "export", `${session.meta.id}.json`);
        // The older exports are of handoffs that are done.
        rmSync(dirname(file), { recursive: true, force: true });
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(session), "utf8");
        return { file };
      }
      default: throw new Error(`Unknown action: ${action}`);
    }
  } finally { db.close(); }
}

if (/[\\/]hub\.mjs$/.test(process.argv[1] ?? "")) {
  let result;
  try { result = await run(process.argv[2], JSON.parse(process.argv[3] ?? "{}")); } catch (e) { result = { error: String(e?.message ?? e) }; process.exitCode = 1; }
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
