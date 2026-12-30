// The names and the folders of the mod, and the agents that it lists.

import { shared, appHome } from "herdr";

export const MOD = "session-hub";
export const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
export const modFolder = () => `${slash(appHome())}/mods/${MOD}`;
export const dataFolder = () => `${slash(appHome())}/data/${MOD}`;
export const modOff = (name) => { const v = shared("herdr-mods.disabled"); return Array.isArray(v) && v.includes(name); };

/** key: the id of the agent in Herdr's list of programs. resume: the arguments that open a session again.
 *  moved: more arguments when the session opens in another folder than its own. Codex asks for the folder without them. */
export const AGENTS = {
  claude: { name: "Claude Code", key: "claude", icon: "icons/claude.svg", run: ["claude"], resume: (id) => ["--resume", id] },
  codex: { name: "Codex", key: "codex", icon: "icons/codex.svg", run: ["codex"], resume: (id) => ["resume", id], moved: (folder) => ["-C", folder] },
  agy: { name: "Antigravity", key: "antigravity", icon: "icons/antigravity.svg", run: ["agy"], resume: (id) => ["--conversation", id] },
  opencode: { name: "OpenCode", key: "opencode", icon: "icons/opencode.svg", tint: true, run: ["opencode"], resume: (id) => ["--session", id] },
};
