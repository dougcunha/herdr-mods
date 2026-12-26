// The session that a handoff starts from, and the calls of the Node engine (engine/).

import { exec, terminals, focused, appHome, window, writeTextFile } from "herdr";
import { dataFolder, modFolder } from "./settings.js";

/** The agents that the engine reads. key: the id of the agent in Herdr's list of programs. */
export const SOURCES = {
  claude: { name: "Claude Code", key: "claude" },
  codex: { name: "Codex", key: "codex" },
  agy: { name: "Antigravity", key: "antigravity" },
  opencode: { name: "OpenCode", key: "opencode" },
};

/** The machine of a terminal address ("ubuntu/t7" is on ubuntu), null for this computer. */
export const machineOf = (address) => (String(address ?? "").includes("/") ? address.slice(0, address.indexOf("/")) : null);

/**
 * The session of a terminal: { agent, id, machine }. The labels come from Agent Resume.
 * Throws an Error with a message for the person when there is none.
 */
export function sessionOfTerminal(address) {
  const terminal = terminals().find((t) => t.address === address);
  const agent = terminal?.labels?.["resume.agent"], id = terminal?.labels?.["resume.session"];
  if (!SOURCES[agent]) throw new Error("This terminal has no agent that Handoff can read. Start it from the terminal of an agent.");
  if (!id) throw new Error(`Herdr does not know the session of this ${SOURCES[agent].name}. Install the hook of Agent Resume and start the agent again.`);
  return { agent, id, machine: machineOf(address) };
}

/**
 * The session that the dialog got: { agent, id, machine } or { terminal } in its props, else the focused terminal.
 * file: the texts of the session in a file of Session Hub, when its machine or its agent cannot give it any more.
 */
export function sourceOf(p) {
  if (SOURCES[p?.agent] && p.id) return { agent: p.agent, id: String(p.id), machine: p.machine ?? null, ...(typeof p.file === "string" ? { file: p.file } : {}) };
  return sessionOfTerminal(p?.terminal ?? focused()?.terminal);
}

// ---- the engine

const lastLine = (text) => (text ?? "").trim().split("\n").pop() ?? "";

function parseAnswer(r) {
  let answer = null;
  try { answer = JSON.parse(lastLine(r.stdout)); } catch { /* below */ }
  if (!answer) throw new Error(lastLine(r.stderr) || `Node ended with code ${r.code} and no answer.`);
  if (answer.error) throw new Error(answer.error);
  return answer;
}

/** Runs run.mjs on this computer. */
export async function engine(action, request = {}, timeout = 60000) {
  let r;
  try {
    r = await exec("node", ["--no-warnings", `${modFolder()}/engine/run.mjs`, action, JSON.stringify({ dir: dataFolder(), ...request })], { timeout });
  } catch (e) {
    if (/tim(ed|e) ?out/i.test(String(e?.message ?? e))) throw new Error("The work took too long and was stopped.");
    throw new Error("Handoff needs Node.js 22.5 or newer on this computer.");
  }
  return parseAnswer(r);
}

const REMOTE_DIR = ".herdr/handoff";
const REMOTE_FILES = ["read.mjs", "readers.mjs", "document.mjs", "state.mjs"];
const SENT = new Set(); // the machines that got the files of this build: a save of the mod starts it again
const isWindowsHere = () => /^[A-Za-z]:/.test(String(appHome()));
const pq = (v) => `'${String(v).replace(/'/g, "''")}'`;

/** Copies a file of this computer to a machine. exec has no stdin, so a local shell pipes it. */
export async function sendFile(machine, local, target) {
  const r = isWindowsHere()
    ? await exec("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
      `$OutputEncoding = [Text.UTF8Encoding]::new($false); [IO.File]::ReadAllText(${pq(local)}) | hc file write --on ${pq(machine)} ${pq(target)}; exit $LASTEXITCODE`], { timeout: 60000 })
    : await exec("sh", ["-c", 'hc file write --on "$1" "$2" < "$3"', "sh", machine, target, local], { timeout: 60000 });
  if (r.code !== 0) throw new Error(`Could not copy a file to ${machine}: ${lastLine(r.stderr || r.stdout)}`);
}

async function remoteRead(machine, action, request) {
  if (!SENT.has(machine)) {
    for (const f of REMOTE_FILES) await sendFile(machine, `${modFolder()}/engine/${f}`, `${REMOTE_DIR}/${f}`);
    SENT.add(machine);
  }
  let r;
  try {
    r = await exec("node", ["--no-warnings", `${REMOTE_DIR}/read.mjs`, action, JSON.stringify(request)], { on: machine, timeout: 120000 });
  } catch (e) {
    throw new Error(`${machine} did not answer, or it has no Node.js 22.5: ${String(e?.message ?? e)}`);
  }
  return parseAnswer(r);
}

/** The facts of a session: { meta, tokens, messages }. */
export function readInfo({ agent, id, machine, file }) {
  if (file) return engine("info", { sessionFile: file, keepFile: true });
  return machine ? remoteRead(machine, "info", { agent, id }) : engine("info", { agent, id });
}

/** Makes a handoff: { item, stats }. how: { mode, jev?, writer?, saved }. */
export async function make({ agent, id, machine, file }, how) {
  const request = { agent, id, machine, ...how };
  if (file) Object.assign(request, { sessionFile: file, keepFile: true });
  else if (machine) {
    // The engine works here, so the conversation comes over. The engine deletes this file.
    const session = await remoteRead(machine, "read", { agent, id });
    request.sessionFile = `${dataFolder()}/incoming-${Date.now()}.json`;
    await writeTextFile(request.sessionFile, JSON.stringify(session), null);
  }
  return engine("make", request, 600000);
}

/** Opens a file with the default program of the system. */
export function openFile(path) {
  const platform = window()?.platform;
  if (platform === "windows") return exec("rundll32", ["url.dll,FileProtocolHandler", path.replace(/\//g, "\\")]);
  return exec(platform === "linux" ? "xdg-open" : "open", [path]);
}
