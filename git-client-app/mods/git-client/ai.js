// The AI texts: a small model (Claude Code or Codex) writes a commit message from the staged diff, or the title
// and the description of a pull request from its commits. The call runs on the machine of the repository.
// Settings: shared("git-client.ai") and shared("git-client.prAi"), set in the Settings tab of PowerMods (kit.json).
import { exec, knownAgents, shared } from "herdr";
import { READ, messagePrompt, cleanMessage, prPrompt, parsePrReply, gitError } from "./git.js";

export const AI_KEY = "git-client.ai";
export const PR_AI_KEY = "git-client.prAi";
const DEFAULT_MODEL = { claude: "haiku", codex: "gpt-6-luna" };
// Characters of diff in the prompt: the whole prompt is one argument. A `.cmd` shim on Windows takes
// 8,191 characters in all, so stay well under it (as tab-namer does).
const DIFF_LIMIT = 6000;

export function aiSettings() {
  const s = shared(AI_KEY), o = s && typeof s === "object" ? s : {};
  return {
    provider: ["claude", "codex"].includes(o.provider) ? o.provider : "auto",
    model: typeof o.model === "string" ? o.model.trim() : "",
    format: ["repo", "conventional", "free"].includes(o.format) ? o.format : "repo",
    instructions: typeof o.instructions === "string" ? o.instructions.trim().slice(0, 1000) : "",
  };
}

export function prAiSettings() {
  const s = shared(PR_AI_KEY), o = s && typeof s === "object" ? s : {};
  return {
    provider: ["claude", "codex"].includes(o.provider) ? o.provider : "auto",
    model: typeof o.model === "string" ? o.model.trim() : "",
    auto: o.auto !== false,
    instructions: typeof o.instructions === "string" ? o.instructions.trim().slice(0, 1000) : "",
  };
}

const installed = new Map(); // machine → { at, ids }
async function engine(on, s) {
  let provider = s.provider;
  if (provider === "auto") {
    const where = on ?? "", known = installed.get(where);
    let ids = known && Date.now() - known.at < 60000 ? known.ids : null;
    if (!ids) {
      ids = new Set();
      try { for (const a of await knownAgents({ on })) if (a.installed) ids.add(String(a.key ?? "").toLowerCase()); } catch {}
      installed.set(where, { at: Date.now(), ids });
    }
    const has = (k) => [...ids].some((id) => id === k || id.startsWith(k));
    provider = has("claude") ? "claude" : has("codex") ? "codex" : null;
  }
  return provider ? { provider, model: s.model || DEFAULT_MODEL[provider] } : null;
}

/** Sends the prompt to the program and the model of the settings `s`. Resolves with the reply, or throws an Error.
 * alone: Claude Code reads no settings and no CLAUDE.md, which can ask for another language or a chat style. */
async function ask(prompt, s, { root, on, alone = false }) {
  const eng = await engine(on, s);
  if (!eng) throw new Error("Claude Code or Codex is not installed.");
  // --no-session-persistence: the call is not a session in the history. --tools "": text only.
  const claude = (extra) => exec("claude", ["-p", prompt, "--model", eng.model, "--no-session-persistence", "--tools", "", ...extra], { cwd: root, on, timeout: 120000 });
  let r = eng.provider === "claude"
    ? await claude(alone ? ["--setting-sources", "", "--system-prompt", "You write texts for GitHub. Reply only with what the request asks for."] : [])
    : await exec("codex", ["exec", "-m", eng.model, "--skip-git-repo-check", "--ephemeral", "-s", "read-only", prompt], { cwd: root, on, timeout: 120000 });
  // Some people sign in through their settings (apiKeyHelper, env): ask again with them.
  if (r.code !== 0 && alone && eng.provider === "claude") r = await claude([]);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `exit code ${r.code}`).trim().split("\n").pop().slice(0, 200));
  // Codex prints its log on stderr and the answer on stdout.
  return r.stdout;
}

/** A message for the staged changes (or all changes with `all`). Resolves with the text, or throws an Error. */
export async function generateMessage({ root, on, all }) {
  const git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
  const scope = all ? ["HEAD"] : ["--cached"];
  const [stat, diff, log] = await Promise.all([
    git(["diff", ...scope, "--stat", "--no-color"]),
    git(["diff", ...scope, "--no-color", "--no-ext-diff", "--no-textconv", "-U2"]),
    git(["log", "-n20", "--format=%s"]),
  ]);
  if (diff.code !== 0) throw new Error(gitError(diff));
  if (!diff.stdout.trim()) throw new Error(all ? "There are no changes." : "Nothing is staged. Stage some changes, or turn on Commit all.");
  const s = aiSettings();
  const text = diff.stdout.length > DIFF_LIMIT ? `${diff.stdout.slice(0, DIFF_LIMIT)}\n… (diff cut)` : diff.stdout;
  const prompt = messagePrompt({ diff: text, stat: stat.stdout, subjects: log.code === 0 ? log.stdout.split("\n").filter(Boolean) : [], format: s.format, instructions: s.instructions });
  const message = cleanMessage(await ask(prompt, s, { root, on }));
  if (!message) throw new Error("The model gave no message.");
  return message;
}

/** The pull request template of the repository at the base of `range`, or "". */
export async function readPrTemplate({ root, on, range }) {
  const git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
  const lists = await Promise.all([git(["ls-tree", "--name-only", range.base]), git(["ls-tree", "--name-only", range.base, ".github/", "docs/"])]);
  const paths = lists.flatMap((r) => (r.code === 0 ? r.stdout.split(/\r?\n/) : []));
  const path = paths.find((p) => /^(\.github\/|docs\/)?pull_request_template\.(md|txt)$/i.test(p));
  if (!path) return "";
  const r = await git(["show", `${range.base}:${path}`]);
  return r.code === 0 ? r.stdout.replace(/\r/g, "").trim() : "";
}

/** { title, body } for the pull request of `range` ({ base, head }: full refs). Throws an Error. */
export async function generatePr({ root, on, range }) {
  const git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
  const span = `${range.base}...${range.head}`;
  const [log, stat, diff, template] = await Promise.all([
    git(["log", "--reverse", "--no-merges", "-n50", "--format=- %s%n%w(0,2,2)%b", `${range.base}..${range.head}`]),
    git(["diff", span, "--stat", "--no-color"]),
    git(["diff", span, "--no-color", "--no-ext-diff", "--no-textconv", "-U2"]),
    readPrTemplate({ root, on, range }).catch(() => ""),
  ]);
  for (const r of [log, diff]) if (r.code !== 0) throw new Error(gitError(r));
  if (!log.stdout.trim() && !diff.stdout.trim()) throw new Error("The branch has no commits that the target lacks.");
  const s = prAiSettings(), short = (ref) => ref.replace(/^refs\/(heads|remotes)\//, "");
  const pr = parsePrReply(await ask(prPrompt({ head: short(range.head), base: short(range.base), commits: log.stdout.replace(/\n\s*\n/g, "\n"),
    stat: stat.stdout, diff: diff.stdout, template, instructions: s.instructions }), s, { root, on, alone: true }));
  if (!pr) throw new Error("The model gave no text.");
  return pr;
}
