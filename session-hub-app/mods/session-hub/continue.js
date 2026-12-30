// Opens a session again (Continue): the command of its agent, with its account, in its folder.

import { exec, knownAgents, panes, run, shared, spaces, terminals } from "herdr";
import { buildAgentLaunch, detectAccounts } from "./accounts.js";
import { globalAgentArgs } from "./core.js";
import { engine } from "./engine.js";
import { homeOf, native, spacesOf } from "./places.js";
import { AGENTS } from "./settings.js";

const machineOf = (address) => (String(address ?? "").includes("/") ? address.slice(0, address.indexOf("/")) : null);

/** The terminal where a session runs now, or null. Agent Resume writes the id of the session on it. */
export function liveTerminal(row) {
  return terminals().find((t) => t.state === "live" && t.status && t.labels?.["resume.session"] === row.id && machineOf(t.address) === row.machine) ?? null;
}

export const shownSpace = () => spaces().find((s) => s.active) ?? null;

/** The places of Continue: { here, folder }: spaces, or null when that place does not fit. */
export function placesOf(row) {
  const here = shownSpace();
  return { here: here && (here.machine ?? null) === row.machine ? here : null, folder: spacesOf(row.cwd, row.machine)[0] ?? null };
}

/** false when a folder is not on its machine. A machine that cannot say it counts as true: the start shows the problem. */
export async function folderExists(path, machine) {
  if (!machine) return (await engine("folder", { path })).exists;
  const r = await exec("sh", ["-c", '[ -d "$1" ]', "sh", path], { on: machine, timeout: 15000 }).catch(() => null);
  return r?.code !== 1;
}

/** The folder where the shown space works now, or "" when the space is on another machine. */
export function shownFolder(machine) {
  const space = shownSpace();
  if (!space || (space.machine ?? null) !== machine) return "";
  const tabs = new Set(space.tabs.map((t) => t.id));
  return panes().find((p) => p.terminal && p.cwd && tabs.has(p.tab))?.cwd ?? "";
}

async function agentOf(row) {
  const spec = AGENTS[row.agent];
  const kept = shared("issues.agents")?.[row.machine ?? "local"]?.list ?? (row.machine ? null : shared("repo-launcher.agents")?.list);
  const list = Array.isArray(kept) ? kept : await knownAgents({ on: row.machine ?? undefined }).catch(() => []);
  return list.find((a) => a.key === spec.key && a.installed !== false) ?? { key: spec.key, name: spec.name, run: spec.run };
}

/** place: "here" (the shown space), "folder" (the space of the folder) or "new" (a new space). */
export async function continueSession(row, place) {
  if (!row.cwd) throw new Error("The folder of this session is not known.");
  const home = await homeOf(row.machine), agent = await agentOf(row);
  let account = null;
  if (row.account && row.account !== "default") {
    account = (await detectAccounts(row.machine, home)).find((a) => a.agent === agent.key && a.label === row.account);
    if (!account) throw new Error(`The account ${row.account} of this session is not there any more.`);
  }
  const spec = AGENTS[row.agent], folder = native(row.cwd);
  const args = [...spec.resume(row.id), ...(row.moved ? spec.moved?.(folder) ?? [] : [])];
  const { argv } = await buildAgentLaunch(agent, args, null, account, row.machine, home, globalAgentArgs(agent.key));
  const name = String(row.name || row.title || agent.name).replace(/\s+/g, " ").slice(0, 40);
  const space = place === "new" ? null : placesOf(row)[place];
  if (place !== "new" && !space) throw new Error("That space is closed. Pick another place.");
  if (!space) { run("space.new", { folder, machine: row.machine ?? "", tab: name, argv }); return; }
  run("tab.new", { space: space.id, folder, name, argv });
  run("space.select", { id: space.id });
}
