// Where a session opens: the home folder of a machine and the spaces of a folder.

import { exec, home, panes, spaces } from "herdr";
import { slash } from "./settings.js";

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
export const native = (folder) => (/^[A-Za-z]:/.test(folder) ? folder.replace(/\//g, "\\") : folder);
