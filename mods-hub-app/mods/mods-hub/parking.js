// Turns a third-party mod off and on, and uninstalls it. This file has no imports: the disk access comes in as
// `io` (see disk.js), so tests/parking.test.mjs runs it in Node, and tools/record-third-party.mjs reads the
// installed files with the same rules.
//
// A kit mod reads the off list by itself (see onoff.js). A third-party mod does not know the list. So the hub
// "parks" it: `mod.json` and `main.js` move to `mod.json.off` and `main.js.off`, and a stub takes their place. The
// code of the mod does not run, its palette entries and link rules are gone, and a key that opens it does nothing.
// The folder stays in mods/, because the bars show an error for a panel whose mod folder is missing.
//
// io: read(path) -> text or null, write(path, text, expected?), remove(path), list(folder) -> file names, mkdir(path),
//     move(from, to), isCommand?(text) -> true for a command of the app.

/** The text that marks a stub. The comment (main.js) and the key (mod.json) both hold it. */
export const STUB_MARK = "mods-hub-stub";
/** The files that a stub replaces, in the order to write them: Herdr docks a mod that has no mod.json. */
const PARKED = ["mod.json", "main.js"];

/** True when `text` is a stub that this file wrote. */
export const isStub = (text) => String(text ?? "").slice(0, 200).includes(STUB_MARK);
/** The place of the original of `rel` while the mod is off. */
export const parkedName = (rel) => `${rel}.off`;
/** True for `mod.json.off` and `main.js.off`. */
export const isParkedFile = (rel) => PARKED.some((f) => parkedName(f) === rel);
/** True for a file that has a stub while the mod is off. */
export const canPark = (rel) => PARKED.includes(rel);

/** The mod.json of the stub. The title stays, so the Mods tab still shows it. */
export const stubManifest = (title) => `${JSON.stringify({ [STUB_MARK]: true, place: "none", ...(title ? { title } : {}) }, null, 2)}\n`;

/** The main.js of the stub: it closes its own dialog, and a tab or a pane of the mod says why it is empty. */
export const stubMain = (title) => `// ${STUB_MARK}: PowerMods turned this mod off. The original file is main.js.off.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme, props, closeOverlay } from "herdr";

const TEXT = ${JSON.stringify(`${title || "This mod"} is off. Turn it on in PowerMods, on the Mods page.`)};

export default class OffMod extends View {
  init(_props, cx) {
    const overlay = props()?.overlay;
    if (overlay) cx.timer.after(1, () => closeOverlay(overlay));
  }
  render() {
    if (props()?.overlay) return div();
    const t = theme();
    return v_flex().size_full().p(12).items_center().justify_center().bg(t.surface)
      .child(div().text_size(12).text_color(t.dim).child(TEXT));
  }
}
`;

/** Turns the mod in folder `dir` off. A mod that is off stays off. A failure puts the files back. */
export async function parkMod(io, dir, title) {
  const originals = [];
  for (const f of PARKED) {
    const text = await io.read(`${dir}/${f}`);
    if (text != null && !isStub(text)) originals.push([f, text]);
  }
  try {
    // All copies first: a stub never replaces a file that has no copy.
    for (const [f, text] of originals) {
      const copy = `${dir}/${parkedName(f)}`;
      await io.write(copy, text);
      if (await io.read(copy) !== text) throw new Error(`Could not save a copy of ${f}`);
    }
    for (const [f] of originals) await io.write(`${dir}/${f}`, f === "mod.json" ? stubManifest(title) : stubMain(title));
  } catch (e) {
    await unparkMod(io, dir).catch(() => null);
    throw e;
  }
}

/**
 * Turns the mod in folder `dir` on. A file that is not a stub any more is newer than the copy (an agent updated
 * the mod while it was off): it stays.
 */
export async function unparkMod(io, dir) {
  const copies = [];
  for (const f of PARKED) {
    const text = await io.read(`${dir}/${parkedName(f)}`);
    if (text == null) continue;
    copies.push(f);
    const now = await io.read(`${dir}/${f}`);
    if (now == null || isStub(now)) await io.write(`${dir}/${f}`, text);
  }
  for (const f of copies) await io.remove(`${dir}/${parkedName(f)}`);
}

// ---------------------------------------------------------------------------
// Uninstall

/**
 * True when a command text runs mod `name`: "mod.open:<mod>" or "<mod>.<command>". `isCommand(text)`: true for a command
 * of the app. A mod can have the name of a command group ("tab"), and "tab.new" must stay then.
 */
const runsMod = (action, name, isCommand) => typeof action === "string"
  && (action === `mod.open:${name}` || (action.startsWith(`${name}.`) && !isCommand(action.split(":")[0])));
const NEVER = () => false;

/** The mod of an entry of dock/panels.json. The same rule as entryMod() in tabs-dock and kanban. */
const entryMod = (e) => e?.mod ?? (e?.run === "mod.open" ? e.args?.name : String(e?.run ?? "").includes(".") ? String(e.run).split(".")[0] : null);

/** dock/panels.json without the entries of mod `name`: `{ data, removed }`. */
export function dropPanels(data, name, isCommand = NEVER) {
  if (!Array.isArray(data?.panels)) return { data, removed: 0 };
  const panels = data.panels.filter((e) => entryMod(e) !== name || (!e.mod && e.run !== "mod.open" && isCommand(e.run)));
  return { data: { ...data, panels }, removed: data.panels.length - panels.length };
}

/** keys.json without the keys that run mod `name`: `{ data, removed }`. */
export function dropKeys(data, name, isCommand = NEVER) {
  let removed = 0;
  const out = {};
  for (const [section, keys] of Object.entries(data ?? {})) {
    if (!keys || typeof keys !== "object" || Array.isArray(keys)) { out[section] = keys; continue; }
    out[section] = Object.fromEntries(Object.entries(keys).filter(([, action]) => {
      if (!runsMod(action, name, isCommand)) return true;
      removed++;
      return false;
    }));
  }
  return { data: out, removed };
}

/** What a layout shows when all its blocks were of the removed mod: a block of Herdr, so the layout stays valid. */
const EMPTY_LAYOUT = { type: "block", content: { mod: "workspace-status" } };

/**
 * A layout without the blocks, the floating blocks and the link rules of mod `name`: `{ data, removed }`. A row, a
 * column or a stack that has no child after that goes too. A stack that showed a removed block shows its first child.
 */
export function dropBlocks(layout, name) {
  let removed = 0;
  const walk = (node) => {
    if (!node || typeof node !== "object") return node;
    if (node.content?.mod === name) { removed++; return null; }
    let out = node;
    if (Array.isArray(node.floating)) {
      const floating = node.floating.filter((f) => f?.content?.mod !== name);
      removed += node.floating.length - floating.length;
      if (floating.length !== node.floating.length) out = { ...out, floating };
    }
    if (!Array.isArray(node.children)) return out;
    const children = node.children.map(walk).filter(Boolean);
    if (node.children.length && !children.length) return null;
    out = { ...out, children };
    if (typeof node.active === "string" && !children.some((c) => c.id === node.active)
      && node.children.some((c) => c?.id === node.active)) out.active = children[0].id;
    return out;
  };
  let data = walk(layout);
  if (!data) {
    const { children: _c, content: _m, active: _a, ...look } = layout ?? {};
    data = { ...look, ...EMPTY_LAYOUT };
  }
  // Herdr adds a mod with link rules to `link_handlers` (mod names).
  if (Array.isArray(data.link_handlers) && data.link_handlers.includes(name)) {
    data = { ...data, link_handlers: data.link_handlers.filter((m) => m !== name) };
    removed++;
  }
  return { data, removed };
}

/** The setup record without mod `name`. A mod of the setup prompt goes to `declined`: the next run does not ask again. */
export function dropRecord(record, name, known) {
  const out = { ...record };
  for (const key of ["third", "items", "files"]) {
    if (!out[key] || !(name in out[key])) continue;
    out[key] = { ...out[key] };
    delete out[key][name];
  }
  if (known) out.declined = [...new Set([...(Array.isArray(record.declined) ? record.declined : []), name])];
  return out;
}

const parse = (text) => { try { return JSON.parse(String(text).replace(/^\uFEFF/, "")); } catch { return null; } };
const print = (data) => `${JSON.stringify(data, null, 2)}\n`;

/**
 * The files outside the mod folder that name mod `name`, with their text now and without the mod:
 * `[{ rel, kind: "panel" | "key" | "block", count, before, after }]`. A file that is not valid JSON is left out.
 */
export async function findReferences(io, home, name) {
  const out = [];
  const look = async (rel, kind, drop) => {
    const before = await io.read(`${home}/${rel}`);
    const data = before == null ? null : parse(before);
    if (!data) return;
    const { data: next, removed } = drop(data, name, io.isCommand);
    if (removed) out.push({ rel, kind, count: removed, before, after: print(next) });
  };
  await look("dock/panels.json", "panel", dropPanels);
  await look("keys.json", "key", dropKeys);
  for (const file of await io.list(`${home}/layouts`)) if (file.endsWith(".json")) await look(`layouts/${file}`, "block", dropBlocks);
  return out;
}

/**
 * Uninstalls the mods `names` (a mod and its parts). Each folder moves to `backups/<stamp>/mods/<name>/`, with the
 * original files of a mod that was off. The dock buttons, the keys and the layout blocks of the mods go away; the
 * backup folder has a copy of each file that changes. `known`: the setup prompt installs these mods.
 * When 1 step fails, all mods and files go back to their places, and the error goes to the caller.
 * Resolves with the backup folder.
 */
export async function uninstallMods(io, { home, names, stamp, known = false }) {
  const backup = `${home}/backups/${stamp}`, saved = new Set();
  const change = async (rel, before, after) => {
    if (!saved.has(rel)) {
      const folder = rel.split("/").slice(0, -1).join("/");
      await io.mkdir(folder ? `${backup}/${folder}` : backup);
      await io.write(`${backup}/${rel}`, before);
      saved.add(rel);
    }
    await io.write(`${home}/${rel}`, after, before);
  };
  const undo = []; // the steps back, the last one first
  await io.mkdir(`${backup}/mods`);
  try {
    for (const name of names) {
      const here = `${home}/mods/${name}`, there = `${backup}/mods/${name}`;
      // The references first: a bar that reads panels.json after the move would show an error for the missing mod.
      for (const r of await findReferences(io, home, name)) {
        await change(r.rel, r.before, r.after);
        undo.unshift(() => io.write(`${home}/${r.rel}`, r.before));
      }
      await io.move(here, there);
      undo.unshift(() => io.move(there, here));
      const rel = "data/herdr-mods-setup.json", text = await io.read(`${home}/${rel}`), record = text == null ? null : parse(text);
      if (record) {
        await change(rel, text, print(dropRecord(record, name, known)));
        undo.unshift(() => io.write(`${home}/${rel}`, text));
      }
    }
  } catch (e) {
    for (const step of undo) await step().catch(() => null);
    throw e;
  }
  // The backup of a mod that was off gets its original files. A failure here leaves the `.off` files beside the stubs.
  for (const name of names) await unparkMod(io, `${backup}/mods/${name}`).catch(() => null);
  return backup;
}
