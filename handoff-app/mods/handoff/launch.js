// Starts the new session: the first prompt, the flags of the agent and the place.

import { run, spaces } from "herdr";
import { buildAgentLaunch } from "./accounts.js";
import { globalAgentArgs, worktrees } from "./core.js";
import { homeOf, native, spacesOf } from "./places.js";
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
