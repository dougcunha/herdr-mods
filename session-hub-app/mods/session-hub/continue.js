// Opens a session again (Continue): the command of its agent, with its account, in its folder.

import { knownAgents, run, shared, spaces, terminals } from "herdr";
import { buildAgentLaunch, detectAccounts } from "./accounts.js";
import { globalAgentArgs } from "./core.js";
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
  const { argv } = await buildAgentLaunch(agent, AGENTS[row.agent].resume(row.id), null, account, row.machine, home, globalAgentArgs(agent.key));
  const folder = native(row.cwd), name = String(row.name || row.title || agent.name).replace(/\s+/g, " ").slice(0, 40);
  const space = place === "new" ? null : placesOf(row)[place];
  if (place !== "new" && !space) throw new Error("That space is closed. Pick another place.");
  if (!space) { run("space.new", { folder, machine: row.machine ?? "", tab: name, argv }); return; }
  run("tab.new", { space: space.id, folder, name, argv });
  run("space.select", { id: space.id });
}
