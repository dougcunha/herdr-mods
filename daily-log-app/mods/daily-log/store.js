// The day file and the summary: where they are, how they are read and written, and the agent call.
// Settings (shared, read at each use): "daily-log.agent" (claude | codex), "daily-log.model"
// (empty: the default of the agent) and "daily-log.folder" (empty: data/daily-log of the app).

import { shared, exec, appHome, home, readTextFile, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { dateKey, dayFile, parseDayFile, cleanReply } from "./summary.js";

const MOD = "daily-log";
const DEFAULT_MODEL = { claude: "haiku", codex: "" };
const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");

/** The agent and the model of the summary: { agent, model, label }. */
export function engine() {
  const agent = shared("daily-log.agent") === "codex" ? "codex" : "claude";
  const typed = typeof shared("daily-log.model") === "string" ? shared("daily-log.model").trim() : "";
  const model = typed || DEFAULT_MODEL[agent];
  return { agent, model, label: `${agent === "codex" ? "Codex" : "Claude"}${model ? ` (${model})` : ""}` };
}

/** The folder of the day files. */
export function folder() {
  const f = shared("daily-log.folder");
  if (typeof f !== "string" || !f.trim()) return `${slash(appHome())}/data/${MOD}`;
  return slash(f.trim().replace(/^~(?=$|[\\/])/, home()));
}

/** The path of the day file of a day. */
export const dayPath = (start) => `${folder()}/${dateKey(start)}.md`;

/** Makes a folder: fs under the app folder, else PowerShell (fs writes only under ~/.config/herdr-app). */
async function makeFolder(dir) {
  if (dir.toLowerCase().startsWith(slash(appHome()).toLowerCase() + "/")) {
    await fs.mkdir(dir, { recursive: true });
    return;
  }
  const quoted = `'${dir.replace(/'/g, "''")}'`;
  const r = await exec("pwsh", ["-NoProfile", "-NonInteractive", "-Command", `New-Item -ItemType Directory -Force -Path ${quoted} | Out-Null`]);
  if (r.code !== 0) throw new Error((r.stderr || `could not make ${dir}`).trim().split("\n")[0]);
}

/** Writes a text file, also over an existing one (writeTextFile needs the text that it replaces). */
async function writeFile(path, text) {
  await makeFolder(path.slice(0, path.lastIndexOf("/")));
  const before = await readTextFile(path);
  await writeTextFile(path, text, before);
}

/** The saved summary of a day: { summary, meta, path } or null. */
export async function readSaved(start) {
  const path = dayPath(start);
  const parsed = parseDayFile(await readTextFile(path));
  return parsed ? { ...parsed, path } : null;
}

/**
 * Asks the agent for the summary of a prompt, then writes the day file.
 * Resolves with { summary, meta, path }; throws an Error with a short message.
 */
export async function summarize(start, prompt, raw) {
  const eng = engine();
  const promptPath = `${slash(appHome())}/data/${MOD}/prompt.md`;
  await writeFile(promptPath, prompt);
  const r = await exec("pwsh", [
    "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
    "-File", `${slash(appHome())}/mods/${MOD}/summarize.ps1`,
    "-Agent", eng.agent, "-PromptFile", promptPath,
    // An empty argument can be lost on the way, and then -Model takes the next one: send it only when set.
    ...(eng.model ? ["-Model", eng.model] : []),
  ], { timeout: 300000 });
  const summary = cleanReply(r.stdout);
  if (r.code !== 0 || !summary) {
    const why = (r.stderr || r.stdout || `exit code ${r.code}`).trim().split("\n").filter(Boolean).pop() ?? "";
    throw new Error(`${eng.label} did not answer: ${why.slice(0, 200)}`);
  }
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  const meta = `summary by ${eng.label}, ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const path = dayPath(start);
  await writeFile(path, dayFile(start, { summary, raw, meta }));
  return { summary, meta, path };
}

// Tab names that only repeat the program: not a name that the person gave.
const GENERIC_TAB = /^(claude( code)?|codex|opencode|antigravity|agy|pwsh|powershell|bash|zsh|sh|cmd|terminal|shell)$/i;

/**
 * The recorder file of powermods-core (data/daily-log/sessions.json): session id → { tab, space,
 * terminal, machine, ... }. A generic tab name becomes null. {} when the file is missing.
 */
export async function readRecorder() {
  let map = {};
  try { map = JSON.parse((await readTextFile(`${slash(appHome())}/data/${MOD}/sessions.json`)) ?? "{}")?.sessions ?? {}; } catch { map = {}; }
  for (const v of Object.values(map)) if (v && typeof v.tab === "string" && GENERIC_TAB.test(v.tab.trim())) v.tab = null;
  return map;
}

/** Opens a file with the default app of the system. */
export function openFile(path) {
  return exec("rundll32", ["url.dll,FileProtocolHandler", path.replace(/\//g, "\\")]);
}
