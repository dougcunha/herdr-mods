// Turns mods off and on, and uninstalls the ones that are not from the kit. The list of off mods is the shared key "herdr-mods.disabled" (mod folder names).
// The bars of the kit (tabs-dock, kanban) read it: they show no button of an off mod, hide its blocks in their
// layout and show Herdr's own mod in place of an off replacement mod (files-md, git-client, space-deck). Each
// kit mod reads it too: while it is off, it draws nothing, closes its dialog and skips its timed work.
// Nothing is deleted: a mod that is on again shows its blocks and buttons again.

import { shared, setShared, panes, run } from "herdr";
import { parkMod, unparkMod, uninstallMods, findReferences } from "./parking.js";
import { disk } from "./disk.js";
import { modsDir, homeDir } from "./mods.js";

export const KEY_OFF = "herdr-mods.disabled";

/** The mods that cannot be turned off: they draw the bars of the layouts and this dialog. */
const FIXED = new Set(["mods-hub", "tabs-dock", "kanban"]);

/**
 * Mods with their own on/off setting: the switch writes that key, not the list. `off` is the value that turns
 * the mod off. agent-cards: tabs-dock shows Herdr's own agents list when the key is false.
 */
const OWN = { "agent-cards": { key: "agent-cards.enabled", off: false } };

/** The list of off mods. */
export function offList() {
  const v = shared(KEY_OFF);
  return Array.isArray(v) ? v.filter((n) => typeof n === "string") : [];
}

/** True for a mod that another person made: the hub can turn it off and uninstall it. */
export const isForeign = (m) => m.origin === "third" || m.origin === "manual";

/** True when the Mods tab shows a switch for mod `m` (a row of scanMods). A required mod (kit.json) has none. */
export function canTurnOff(m) {
  return (m.origin === "kit" || isForeign(m)) && !FIXED.has(m.name) && !m.partOf && !m.required;
}

/** True when mod `m` is on. */
export function isOn(m) {
  const own = OWN[m.name];
  if (own) return shared(own.key) !== own.off;
  return !m.parked && !offList().includes(m.partOf || m.name);
}

/** Mod `m` and its parts ("partOf"): they go on and off, and away, together. `mods`: all rows of scanMods. */
export const withParts = (m, mods) => [m, ...mods.filter((x) => x.partOf === m.name)];

/** Puts `names` in the off list, or takes them out. The bars and the kit mods follow at once. */
export function listOff(names, off) {
  const list = offList().filter((n) => !names.includes(n));
  setShared(KEY_OFF, off ? [...list, ...names] : list.length ? list : null);
}

/**
 * Turns mod `m` on or off, with its parts. A kit mod reads the off list itself. A third-party or manual mod does
 * not, so its files are parked too (see parking.js). Rejects when the files cannot change; the list then goes back.
 */
export async function setOn(m, on, mods) {
  const own = OWN[m.name];
  if (own) {
    setShared(own.key, on ? null : own.off);
    return;
  }
  const all = withParts(m, mods), names = all.map((x) => x.name);
  if (!isForeign(m)) return listOff(names, !on);
  // Off: the bars hide the mod first, so no block shows the stub. On: the files first, for the same reason.
  if (!on) listOff(names, true);
  const done = [];
  try {
    for (const x of all) {
      const dir = `${modsDir()}/${x.name}`;
      await (on ? unparkMod(disk, dir) : parkMod(disk, dir, x.title || x.name));
      x.parked = !on;
      done.push(x);
    }
  } catch (e) {
    for (const x of done) {
      const dir = `${modsDir()}/${x.name}`;
      await (on ? parkMod(disk, dir, x.title || x.name) : unparkMod(disk, dir)).then(() => { x.parked = on; }, () => null);
    }
    if (!on) listOff(names, false);
    throw e;
  }
  if (on) listOff(names, false);
}

/**
 * Uninstalls the third-party or manual mod `m` with its parts: the folders move to `backups/`, and the dock buttons,
 * the keys and the layout blocks of the mods go away. Resolves with the backup folder (forward slashes).
 */
export async function uninstall(m, mods) {
  const all = withParts(m, mods), names = all.map((x) => x.name);
  const pad = (n) => String(n).padStart(2, "0"), d = new Date();
  const stamp = `mods-hub-uninstall-${m.name}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const backup = await uninstallMods(disk, { home: homeDir(), names, stamp, known: m.origin === "third" });
  // The panes and tabs that show the mod: its folder is gone.
  for (const p of panes()) if (names.includes(p.mod)) { try { run("pane.close", { pane: p.pane }); } catch { /* it closed already */ } }
  listOff(names, false);
  return backup;
}

/** What an uninstall of `m` and its parts takes away outside the mod folders: `{ panel, key, block }` (counts). */
export async function references(m, mods) {
  const counts = { panel: 0, key: 0, block: 0 };
  for (const x of withParts(m, mods)) for (const r of await findReferences(disk, homeDir(), x.name)) counts[r.kind] += r.count;
  return counts;
}
