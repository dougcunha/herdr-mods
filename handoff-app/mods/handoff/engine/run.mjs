// The command that the mod starts with Node: node run.mjs <action> <request as JSON>
//   info: { agent, id } -> { meta, tokens, messages }        the facts of a session, for the dialog
//   read: { agent, id } -> { meta, messages }                the whole conversation (for a remote machine)
//   make: { agent, id | sessionFile, mode, out, machine?, jev?, writer? } -> { file, tokens, stats? }
//         mode "jev":   jev = { url, keyEnv, model?, maxTokens? }
//         mode "agent": writer = { agent: "claude" | "codex", model? }
// It prints one line of JSON. On a problem that line is { error } and the exit code is 1.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { readSession } from "./readers.mjs";
import { DEFAULTS, fitWithoutScores, jevAsker, pruneWithJev } from "./jev.mjs";
import { estimateTokens } from "./state.mjs";
import { agentDocument, jevDocument, parseReply, renderText, writerPrompt } from "./document.mjs";

const WRITER_TIMEOUT_MS = 8 * 60000;
// The writer reads the conversation with cut results: the texts carry the work.
const WRITER_MAX_TOKENS = 120000;

const textTokens = (messages) => messages.reduce((sum, m) => sum + (m.text ? estimateTokens(renderText(m)) : 0), 0);

async function source(request) {
  if (!request.sessionFile) return readSession(request);
  return JSON.parse(readFileSync(request.sessionFile, "utf8"));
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
  mkdirSync(dirname(request.out), { recursive: true });
  writeFileSync(request.out, text, "utf8");
  return { file: request.out, tokens: estimateTokens(text), stats };
}

export async function run(action, request) {
  if (action === "make") return make(request);
  const session = await readSession(request);
  if (action === "read") return session;
  if (action === "info") return { meta: session.meta, tokens: textTokens(session.messages), messages: session.messages.length };
  throw new Error(`Unknown action: ${action}`);
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("/engine/run.mjs")) {
  try {
    process.stdout.write(`${JSON.stringify(await run(process.argv[2], JSON.parse(process.argv[3] ?? "{}")))}\n`);
  } catch (e) {
    process.stdout.write(`${JSON.stringify({ error: String(e?.message ?? e) })}\n`);
    process.exitCode = 1;
  }
}
