// The command that the mod starts with Node on this computer: node run.mjs <action> <request as JSON>
//   find: { agent, id, machine?, dir, writer, settings } -> { key, questions, actions }   the questions in the last answer of a session
//   last: { agent, id, machine? } -> { key }                           names the last answer: did the session go on?
//   test: { "handoff.jev": …, "agent-wall.questionsWriter": … } -> { text }   looks at a made-up answer
// settings: the shared keys of the Jev provider (providers.js, a copy of the file of handoff).
// The mod gives only the id of the session: the text of an answer is never in the arguments of a program.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { settledAnswer } from "./last.mjs";
import { SYSTEM, VERSION, askJev, findQuestions } from "./find.mjs";
import { resolveJev } from "./providers.js";

const MODEL_TIMEOUT_MS = 60000;
const REMOTE_TIMEOUT_S = 20;
const KEEP_MS = 14 * 24 * 3600 * 1000;
const WRITERS = { claude: { name: "Claude Code", model: "haiku" }, codex: { name: "Codex", model: "gpt-6-luna" } };

function findProgram(name) {
  const names = process.platform === "win32" ? [`${name}.exe`, `${name}.cmd`] : [name];
  const dirs = (process.env.PATH ?? process.env.Path ?? "").split(delimiter).filter(Boolean);
  for (const n of names) for (const d of dirs) if (existsSync(join(d, n))) return join(d, n);
  return null;
}

/** The arguments of a headless agent that reads the prompt from stdin and only writes text. */
export function writerArgs(writer) {
  const { model } = WRITERS[writer];
  return writer === "codex"
    ? ["exec", "--skip-git-repo-check", "--ephemeral", "-s", "read-only", "-m", model, "-c", "model_reasoning_effort=low", "-"]
    // --safe-mode: no hooks, plugins, MCP servers or CLAUDE.md. --no-session-persistence: not a session in the history.
    : ["-p", "--model", model, "--no-session-persistence", "--safe-mode", "--tools", "", "--system-prompt", SYSTEM];
}

export function askModel(writer, prompt) {
  const program = findProgram(writer);
  if (!program) throw new Error(`${WRITERS[writer].name} is not installed on this computer.`);
  const shim = program.endsWith(".cmd"), args = writerArgs(writer);
  return new Promise((resolve, reject) => {
    // A .cmd shim runs only through the shell; none of the arguments holds a quote.
    const child = spawn(shim ? `"${program}"` : program, shim ? args.map((a) => `"${a}"`) : args, { cwd: tmpdir(), shell: shim, windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error(`${WRITERS[writer].name} took more than 1 minute.`)); }, MODEL_TIMEOUT_MS);
    child.stdout.setEncoding("utf8").on("data", (d) => { out += d; });
    child.stderr.setEncoding("utf8").on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error((err || out).trim().split("\n").pop() || `${WRITERS[writer].name} ended with code ${code}.`));
      else resolve(out);
    });
    child.stdin.on("error", () => {}); // the agent ended before it read all: "close" tells why
    child.stdin.end(prompt);
  });
}

function tools({ writer, settings }) {
  const w = WRITERS[writer] ? writer : "claude", provider = resolveJev((k) => settings?.[k]), key = provider && process.env[provider.keyEnv];
  return {
    writer: w, provider: key ? provider : null,
    jev: key && provider.url ? (text) => askJev({ url: provider.url, key, model: provider.model }, text) : null,
    model: (prompt) => askModel(w, prompt),
  };
}

/**
 * The last answer of a session on another machine. Node runs last.mjs there: it gets the program from stdin, so no file
 * goes to the machine. The models run on this computer.
 */
function remoteAnswer(machine, { agent, id }, tries) {
  if (!/^[^-\s][^\s]*$/.test(machine)) throw new Error("The name of the machine is not valid.");
  const program = `${readFileSync(fileURLToPath(new URL("./last.mjs", import.meta.url)), "utf8")}
process.stdout.write("\\n" + JSON.stringify({ last: await settledAnswer(${JSON.stringify({ agent, id })}, ${tries}) }) + "\\n");\n`;
  return new Promise((resolve, reject) => {
    const child = spawn("hc", ["exec", "-i", "--on", machine, "--timeout", String(REMOTE_TIMEOUT_S), "node", "--input-type=module", "-"], { windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(() => child.kill(), (REMOTE_TIMEOUT_S + 10) * 1000);
    child.stdout.setEncoding("utf8").on("data", (d) => { out += d; });
    child.stderr.setEncoding("utf8").on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", () => {
      clearTimeout(timer);
      let answer = null;
      try { answer = JSON.parse(out.trim().split("\n").pop()); } catch { /* below */ }
      if (answer && "last" in answer) resolve(answer.last);
      else reject(new Error(`${machine} gave no answer. It needs Node.js. ${err.trim().split("\n").pop()}`.trim()));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(program);
  });
}

const answerOf = (request, tries) => (request.machine ? remoteAnswer(String(request.machine), request, tries) : settledAnswer(request, tries));

function dropOld(dir) {
  for (const f of readdirSync(dir)) {
    const path = join(dir, f);
    try { if (Date.now() - statSync(path).mtimeMs > KEEP_MS) rmSync(path, { force: true }); } catch { /* another run took it */ }
  }
}

async function find(request) {
  const last = await answerOf(request, 4);
  if (!last) return { key: null, questions: [], actions: [] };
  // 1 file for each answer, so an answer goes to the models only once, also after a restart.
  const name = createHash("sha256").update(`${VERSION}\n${request.agent}\n${request.machine ? `${request.machine}/` : ""}${request.id}\n${last.key}\n${last.text}`).digest("hex").slice(0, 32);
  const file = join(request.dir, `${name}.json`);
  try {
    const { questions, actions } = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(questions) && Array.isArray(actions)) return { key: last.key, questions, actions };
  } catch { /* a new answer */ }
  const result = await findQuestions(last.text, tools(request));
  mkdirSync(request.dir, { recursive: true, mode: 0o700 });
  dropOld(request.dir);
  writeFileSync(`${file}.${process.pid}`, JSON.stringify(result), { mode: 0o600 });
  renameSync(`${file}.${process.pid}`, file);
  return { key: last.key, ...result };
}

const SAMPLE = "I added the search box and its tests. All 12 tests pass. Please verify the layout on your phone.\n\nDo you want me to commit this to main?";

async function test(values) {
  const t = tools({ writer: values["agent-wall.questionsWriter"], settings: values }), start = Date.now();
  const seconds = () => ((Date.now() - start) / 1000).toFixed(1);
  let note = "Jev is not set up, so the model looks at every answer.";
  if (t.jev) { await t.jev(SAMPLE); note = `${t.provider.name} (Jev) answered in ${seconds()} s.`; }
  const found = await findQuestions(SAMPLE, { jev: null, model: t.model });
  if (found.questions.length !== 1 || !found.questions[0].options.length || !found.actions.length) throw new Error(`${note} ${WRITERS[t.writer].name} missed the sample question or action.`);
  return { text: `${note} ${WRITERS[t.writer].name} (${WRITERS[t.writer].model}) found the question and the action. ${seconds()} s in all.` };
}

const ACTIONS = { find, test, last: async (request) => ({ key: (await answerOf(request, 1))?.key ?? null }) };

if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  let answer;
  try { answer = await ACTIONS[process.argv[2]](JSON.parse(process.argv[3] ?? "{}")); } catch (e) { answer = { error: String(e?.message ?? e) }; }
  console.log(JSON.stringify(answer));
  process.exitCode = answer.error ? 1 : 0;
}
