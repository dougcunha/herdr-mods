// Starts the new session: the first prompt, the flags of the agent and the place.

import { exec, home, panes, run, spaces } from "herdr";
import { buildAgentLaunch } from "./accounts.js";
import { globalAgentArgs, worktrees } from "./core.js";
import { sendFile } from "./source.js";
import { slash } from "./settings.js";

/** The model choices of each agent. models: null = the person types a name. */
export const MODELS = {
  claude: { models: ["fable", "opus", "sonnet", "haiku"], flag: "--model" },
  codex: { models: null, flag: "-m" },
  opencode: { models: null, flag: "-m" },
  antigravity: { models: null, flag: "--model" },
};
const SAFE_MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,79}$/;

/** The first prompt. The document stays in its file: a Windows command line has a size limit. */
export function firstPrompt(file, nextStep) {
  const step = String(nextStep ?? "").trim();
  return `Read the complete file ${file}. It is a handoff: it holds the work of an earlier session that you continue now. `
    + (step ? `After you read it, do this: ${step}` : "After you read it, say in 1 line that you know the context, in the language of the handoff, and wait for my next message.");
}

/** The home folder of a machine (null: this computer), or an Error. */
export async function homeOf(on) {
  if (!on) return slash(home());
  // Git Bash on Windows says /c/Users/x: cygpath turns it into C:/Users/x.
  const r = await exec("sh", ["-c", 'h=$HOME; command -v cygpath >/dev/null 2>&1 && h=$(cygpath -m "$h"); printf %s "$h"'], { on }).catch(() => null);
  const h = r?.code === 0 ? r.stdout.trim() : "";
  if (!/^(\/|[A-Za-z]:\/)/.test(h)) throw new Error(`Cannot read the home folder of ${on}.`);
  return h;
}

const key = (path) => (/^[A-Za-z]:/.test(slash(path)) ? slash(path).toLowerCase() : slash(path));

/** The open spaces of a machine that work in a folder now, the best one first. */
export function spacesOf(folder, machine, allSpaces = spaces(), allPanes = panes()) {
  if (!folder) return [];
  const want = key(folder);
  const score = (s) => {
    const tabs = new Set(s.tabs.map((t) => t.id));
    const cwds = allPanes.filter((p) => p.terminal && p.cwd && tabs.has(p.tab)).map((p) => key(p.cwd));
    if (cwds.includes(want)) return s.active ? 4 : 3;
    if (cwds.some((c) => c.startsWith(`${want}/`))) return s.active ? 2 : 1;
    return 0;
  };
  return allSpaces.filter((s) => (s.machine ?? null) === (machine ?? null)).map((s) => ({ s, n: score(s) })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.s);
}

/** The folder with the slashes of its machine. */
const native = (folder) => (/^[A-Za-z]:/.test(folder) ? folder.replace(/\//g, "\\") : folder);

/**
 * Starts an agent with a handoff.
 *   agent: from knownAgents(); account: from detectAccounts() or null; model: a name or "";
 *   item: the handoff; nextStep: a text or "";
 *   machine: where the new session runs (null: this computer);
 *   place: { kind: "folder", folder } | { kind: "space", id } | { kind: "worktree", repo, branch, choice }
 */
export async function startSession({ agent, account, model, item, nextStep, machine, place }) {
  if (model && !SAFE_MODEL.test(model)) throw new Error("A model name has letters, digits and . _ : / @ - only.");
  const homeFolder = await homeOf(machine);
  let file = item.file;
  if (machine) {
    file = `${homeFolder}/.herdr/handoff/docs/${item.id}/handoff.md`;
    await sendFile(machine, item.file, `.herdr/handoff/docs/${item.id}/handoff.md`);
  }
  const extra = [];
  if (model && MODELS[agent.key]) extra.push(MODELS[agent.key].flag, model);
  // These agents ask before they read outside their folder: this gives it the folder of this document only.
  if (agent.key === "claude" || agent.key === "antigravity") extra.push(`--add-dir=${slash(file).replace(/\/[^/]+$/, "")}`);
  const launch = await buildAgentLaunch(agent, extra, firstPrompt(file, nextStep), account, machine, homeFolder, globalAgentArgs(agent.key));
  const tab = `Handoff: ${String(item.title || agent.name).replace(/\s+/g, " ").slice(0, 32)}`;

  if (place.kind === "worktree") {
    await worktrees().create({ repo: place.repo, branch: place.branch, choice: place.choice, on: machine, name: place.branch.slice(0, 40), select: true, agent: { ...launch, tab } });
    return;
  }
  if (place.kind === "space") {
    if (!spaces().some((s) => s.id === place.id)) throw new Error("That space is closed. Pick another one.");
    run("tab.new", { space: place.id, name: tab, ...launch });
    run("space.select", { id: place.id });
    return;
  }
  const folder = native(place.folder);
  const open = spacesOf(place.folder, machine)[0];
  if (open) {
    run("tab.new", { space: open.id, folder, name: tab, ...launch });
    run("space.select", { id: open.id });
  } else run("space.new", { folder, machine: machine ?? "", tab, ...launch });
}
