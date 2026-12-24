// node --test mods-hub-app/tests/parking.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  isStub, parkMod, unparkMod, stubManifest, dropPanels, dropKeys, dropBlocks, dropRecord, uninstallMods,
} from "../mods/mods-hub/parking.js";

/** A disk in memory. `files`: path -> text. */
function memory(files, { failWrite, failMove } = {}) {
  const map = new Map(Object.entries(files));
  return {
    map,
    read: async (p) => map.get(p) ?? null,
    write: async (p, text) => { if (failWrite?.(p, text)) throw new Error("disk full"); map.set(p, text); },
    remove: async (p) => { map.delete(p); },
    list: async (d) => [...map.keys()].filter((p) => p.startsWith(`${d}/`)).map((p) => p.slice(d.length + 1)).filter((p) => !p.includes("/")),
    mkdir: async () => {},
    move: async (from, to) => {
      if (failMove?.(from)) throw new Error("in use");
      for (const [p, text] of [...map]) if (p.startsWith(`${from}/`)) { map.delete(p); map.set(to + p.slice(from.length), text); }
    },
  };
}

const MOD = { "m/mod.json": '{ "title": "X", "palette": [1], "link_handlers": [2] }', "m/main.js": "original code", "m/ui.js": "ui" };

test("off and on again gives the same files", async () => {
  const io = memory(MOD);
  await parkMod(io, "m", "X");
  assert.ok(isStub(io.map.get("m/main.js")) && isStub(io.map.get("m/mod.json")));
  assert.deepEqual(Object.keys(JSON.parse(io.map.get("m/mod.json"))).sort(), ["mods-hub-stub", "place", "title"]);
  await parkMod(io, "m", "X"); // a second time must not save the stub as the original
  await unparkMod(io, "m");
  assert.deepEqual(Object.fromEntries(io.map), MOD);
});

test("a failed stub puts the mod back", async () => {
  const io = memory(MOD, { failWrite: (p, text) => p === "m/main.js" && isStub(text) });
  await assert.rejects(parkMod(io, "m", "X"), /disk full/);
  assert.deepEqual(Object.fromEntries(io.map), MOD);
});

test("a failed copy leaves the mod on, with no .off file", async () => {
  const io = memory(MOD, { failWrite: (p) => p === "m/main.js.off" });
  await assert.rejects(parkMod(io, "m", "X"), /disk full/);
  assert.deepEqual(Object.fromEntries(io.map), MOD);
});

test("on keeps a file that an update replaced while the mod was off", async () => {
  const io = memory(MOD);
  await parkMod(io, "m", "X");
  io.map.set("m/main.js", "newer code");
  await unparkMod(io, "m");
  assert.equal(io.map.get("m/main.js"), "newer code");
  assert.equal(io.map.get("m/mod.json"), MOD["m/mod.json"]);
  assert.ok(!io.map.has("m/main.js.off"));
});

test("panels, keys and blocks of 1 mod go, the others stay", () => {
  const panels = dropPanels({ panels: [{ id: "a", mod: "x" }, { id: "b", run: "mod.open", args: { name: "x" } }, { id: "c", run: "x.go" }, { id: "d", mod: "x-pane" }] }, "x");
  assert.deepEqual([panels.removed, panels.data.panels.map((p) => p.id)], [3, ["d"]]);
  const keys = dropKeys({ global: { a: "mod.open:x", b: "mod.open:x-pane", c: "x.go", d: null }, note: "text" }, "x");
  assert.deepEqual(keys, { removed: 2, data: { global: { b: "mod.open:x-pane", d: null }, note: "text" } });
  // A mod with the name of a command group of the app does not take the app's own commands.
  const isCommand = (text) => text === "tab.new";
  assert.deepEqual(dropKeys({ global: { a: "tab.new", b: "tab.mine", c: "mod.open:tab" } }, "tab", isCommand), { removed: 2, data: { global: { a: "tab.new" } } });
  assert.equal(dropPanels({ panels: [{ id: "a", run: "tab.new" }, { id: "b", run: "tab.mine" }] }, "tab", isCommand).removed, 1);
  const block = (id, mod) => ({ id, type: "block", content: { mod } });
  const blocks = dropBlocks({ id: "r", link_handlers: ["x", "y"], floating: [block("f", "x")], children: [
    { id: "only", children: [block("p", "x")] },
    { id: "stack", active: "q", children: [block("q", "x"), block("s", "y")] },
  ] }, "x");
  assert.equal(blocks.removed, 4);
  assert.deepEqual(blocks.data, { id: "r", link_handlers: ["y"], floating: [], children: [{ id: "stack", active: "s", children: [block("s", "y")] }] });
  // A layout that showed only this mod keeps its look and stays valid.
  assert.deepEqual(dropBlocks({ id: "r", type: "row", theme: "T", children: [block("p", "x")] }, "x"),
    { removed: 1, data: { id: "r", type: "block", theme: "T", content: { mod: "workspace-status" } } });
});

test("the record forgets the mod, and only a mod of the setup is declined", () => {
  const record = { version: 9, third: { x: {}, y: {} }, declined: ["z"] };
  assert.deepEqual(dropRecord(record, "x", true), { version: 9, third: { y: {} }, declined: ["z", "x"] });
  assert.deepEqual(dropRecord(record, "x", false), { version: 9, third: { y: {} }, declined: ["z"] });
});

const HOME = {
  "h/mods/x/mod.json": "{}", "h/mods/x/main.js": "x code", "h/mods/y/main.js": "y code",
  "h/dock/panels.json": '{"panels":[{"id":"x","mod":"x"},{"id":"y","mod":"y"}]}',
  "h/keys.json": '{"global":{"ctrl-x":"mod.open:x"}}',
  "h/layouts/a.json": '{"id":"r","children":[{"id":"y","content":{"mod":"y"}}]}',
  "h/data/herdr-mods-setup.json": '{"version":9,"third":{"x":{}}}',
};

test("uninstall moves an off mod with its original files and saves the files that it changes", async () => {
  const io = memory(HOME);
  await parkMod(io, "h/mods/x", "X");
  const backup = await uninstallMods(io, { home: "h", names: ["x"], stamp: "s", known: true });
  assert.equal(backup, "h/backups/s");
  assert.equal(io.map.get("h/backups/s/mods/x/main.js"), "x code");
  assert.ok(![...io.map.keys()].some((p) => p.startsWith("h/mods/x/") || p.endsWith(".off")));
  assert.deepEqual(JSON.parse(io.map.get("h/dock/panels.json")).panels.map((p) => p.id), ["y"]);
  assert.deepEqual(JSON.parse(io.map.get("h/keys.json")), { global: {} });
  assert.equal(io.map.get("h/layouts/a.json"), HOME["h/layouts/a.json"]);
  assert.deepEqual(JSON.parse(io.map.get("h/data/herdr-mods-setup.json")).declined, ["x"]);
  for (const f of ["dock/panels.json", "keys.json", "data/herdr-mods-setup.json"]) assert.equal(io.map.get(`h/backups/s/${f}`), HOME[`h/${f}`]);
});

test("2 mods: the backup keeps the files as they were before the first one", async () => {
  const io = memory(HOME);
  await uninstallMods(io, { home: "h", names: ["x", "y"], stamp: "s" });
  assert.equal(io.map.get("h/backups/s/dock/panels.json"), HOME["h/dock/panels.json"]);
  assert.deepEqual(JSON.parse(io.map.get("h/dock/panels.json")).panels, []);
});

test("a folder that cannot move keeps its references", async () => {
  const io = memory(HOME, { failMove: () => true });
  await assert.rejects(uninstallMods(io, { home: "h", names: ["x"], stamp: "s", known: true }), /in use/);
  for (const p of Object.keys(HOME)) assert.equal(io.map.get(p), HOME[p]);
});

test("a failure of the second mod or of the record puts everything back", async () => {
  for (const fail of [{ failMove: (from) => from === "h/mods/y" }, { failWrite: (p, text) => p === "h/data/herdr-mods-setup.json" && text.includes("declined") }]) {
    const io = memory(HOME, fail);
    await assert.rejects(uninstallMods(io, { home: "h", names: ["x", "y"], stamp: "s", known: true }));
    for (const p of Object.keys(HOME)) assert.equal(io.map.get(p), HOME[p], p);
  }
});

test("the stub manifest is valid JSON with a marker", () => assert.ok(isStub(stubManifest("")) && JSON.parse(stubManifest("")).place === "none"));
