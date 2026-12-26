// The command that the mod starts with Node on this computer: node run.mjs <action> <request as JSON>
//   info, read: see read.mjs. info also takes { sessionFile, keepFile: true }: a session in a file
//   check: { keyEnv? } -> { node, key }                      is there a value in the variable of the key?
//   test:  { "handoff.jev": …, … } (the shared keys of the settings) -> { text }   asks Jev about a tiny made-up conversation
//   make:  { dir, agent, id | sessionFile, mode, saved?, machine?, jev?, writer? } -> { item, stats }
//          mode "jev":   jev = { url, keyEnv, model?, maxTokens? }
//          mode "agent": writer = { agent: "claude" | "codex", model? }
//   list:  { dir } -> { items }                              also removes the old ones (store.mjs)
//   save:  { dir, id, saved } -> { items }
//   drop:  { dir, id } -> { items }

import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { readSession } from "./readers.mjs";
import { DEFAULTS, fitWithoutScores, jevAsker, pruneWithJev } from "./jev.mjs";
import { estimateTokens } from "./state.mjs";
import { agentDocument, jevDocument, parseReply, writerPrompt } from "./document.mjs";
import { answer, describe, read } from "./read.mjs";
import { resolveJev } from "./providers.js";
import { add, drop, prune, setSaved } from "./store.mjs";

const WRITER_TIMEOUT_MS = 8 * 60000;
// The writer reads the conversation with cut results: the texts carry the work.
const WRITER_MAX_TOKENS = 120000;

async function source(request) {
  if (!request.sessionFile) return readSession(request);
  // The conversation of another machine, in a temporary file of the mod.
  try { return JSON.parse(readFileSync(request.sessionFile, "utf8")); } finally { if (!request.keepFile) rmSync(request.sessionFile, { force: true }); }
}

/** The full path of a program on the PATH, or null. On Windows: an .exe first, then a .cmd shim. */
export function findProgram(name, env = process.env, windows = process.platform === "win32") {
  const names = windows ? [`${name}.exe`, `${name}.cmd`] : [name];
  const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
  for (const n of names) for (const d of dirs) if (existsSync(join(d, n))) return join(d, n);
  return null;
}

/** The arguments of a headless agent that reads its prompt from stdin and only writes text. */
export function writerArgs({ agent, model }) {
  if (agent === "codex") return ["exec", "--skip-git-repo-check", "--ephemeral", "-s", "read-only", ...(model ? ["-m", model] : []), "-"];
  const system = "You write handoff documents from data that you get. You never use tools. You reply only with the handoff block that the user asks for.";
  // --no-session-persistence: this call is not a session in the history.
  return ["-p", "--no-session-persistence", "--tools", "", "--system-prompt", system, ...(model ? ["--model", model] : [])];
}

function askWriter(writer, prompt) {
  const program = findProgram(writer.agent);
  if (!program) throw new Error(`${writer.agent} is not installed on this computer.`);
  const shim = program.endsWith(".cmd");
  const args = writerArgs(writer);
  return new Promise((resolve, reject) => {
    // A .cmd shim runs only through the shell; none of the arguments holds a quote.
    const child = spawn(shim ? `"${program}"` : program, shim ? args.map((a) => `"${a}"`) : args, { cwd: tmpdir(), shell: shim, windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("The agent took more than 8 minutes.")); }, WRITER_TIMEOUT_MS);
    child.stdout.setEncoding("utf8").on("data", (d) => { out += d; });
    child.stderr.setEncoding("utf8").on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error((err || out).trim().split("\n").slice(-3).join(" ") || `The agent ended with code ${code}.`));
      else resolve(out);
    });
    child.stdin.on("error", () => {}); // the agent ended before it read all: "close" tells why
    child.stdin.end(prompt);
  });
}

async function make(request) {
  const session = await source(request);
  if (!session.messages.length) throw new Error("This session has no messages.");
  const meta = { ...session.meta, machine: request.machine ?? null };
  let text, stats = null;
  if (request.mode === "jev") {
    const { url, keyEnv, model, ...options } = request.jev ?? {};
    const ask = jevAsker({ url, model: model || undefined, key: process.env[keyEnv] });
    const maxTokens = options.maxTokens || DEFAULTS.maxTokens;
    const kept = await pruneWithJev(session.messages, ask, { ...options, maxTokens });
    stats = kept.stats;
    text = jevDocument(meta, kept.messages);
  } else if (request.mode === "agent") {
    // With no scores every call has the same weight: the newest ones enter first.
    const body = parseReply(await askWriter(request.writer, writerPrompt(meta, fitWithoutScores(session.messages, WRITER_MAX_TOKENS))));
    if (!body) throw new Error("The agent did not write a handoff.");
    text = agentDocument(meta, body);
  } else throw new Error(`Unknown mode: ${request.mode}`);
  const item = add(request.dir, text, {
    agent: meta.agent, session: meta.id, machine: meta.machine, title: meta.title, cwd: meta.cwd,
    mode: request.mode, tokens: estimateTokens(text), sourceUpdatedAt: meta.updatedAt, saved: request.saved === true,
  });
  return { item, stats };
}

// 1 tool call in the past and a new question: the smallest conversation that Jev can judge. No text of the person.
const SAMPLE = [
  { role: "user", text: "Which port does the server use?", toolUses: [] },
  { role: "assistant", text: "", toolUses: [{ tool_use_id: "sample", tool: "Read", input: { file_path: "config.json" } }] },
  { role: "user", text: "", toolUses: [], toolResults: [{ tool_use_id: "sample", text: '{ "port": 8080 }' }] },
  { role: "assistant", text: "Port 8080.", toolUses: [] },
];

/** Tests the Jev settings with a real request. */
async function testJev(values) {
  const jev = resolveJev((key) => values[key]);
  if (!jev) throw new Error("Choose a Jev provider first.");
  if (!jev.url) throw new Error("Write the Jev address of the custom provider.");
  if (!jev.keyEnv) throw new Error("Write the name of the variable that holds the key.");
  const key = process.env[jev.keyEnv];
  if (!key) throw new Error(`The variable ${jev.keyEnv} is empty. Set it, then start Herdr again.`);
  const start = Date.now();
  await pruneWithJev(SAMPLE, jevAsker({ url: jev.url, model: jev.model, key, timeoutMs: 20000 }), { preserveRecent: 1 });
  return { text: `${jev.name} answered in ${((Date.now() - start) / 1000).toFixed(1)} s with ${jev.model} and ${jev.keyEnv}.` };
}

export async function run(action, request) {
  switch (action) {
    case "make": return make(request);
    case "check": return { node: process.versions.node, key: Boolean(request.keyEnv && process.env[request.keyEnv]) };
    case "test": return testJev(request);
    case "list": return { items: prune(request.dir) };
    case "save": return { items: setSaved(request.dir, request.id, request.saved) };
    case "drop": return { items: drop(request.dir, request.id) };
    case "info": return request.sessionFile ? describe(await source(request)) : read(action, request);
    default: return read(action, request);
  }
}

if (/[\\/]run\.mjs$/.test(process.argv[1] ?? "")) await answer(run);
