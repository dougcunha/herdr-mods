// The fields of the Settings tab. Each kit mod describes its settings in the
// `settings` list of its kit.json. A field reads and writes 1 shared() key, or
// 1 property of the object in that key (`path`). The `key` type writes
// keys.json instead (see keys.js), and `action` runs a Herdr command.
//
// Field: { id, type, label, hint?, key?, path?, default?, ... }
//   bool        values?: [on, off] when the key holds other values than true/false
//   enum        options: [{ value, label, sound? }]; a value of null or "" removes the key; sound plays on pick
//               optionsKey?: a shared() key with more options, a list that the mod writes ([{ value, label }])
//   number      min, max, step, scale? (shown = stored / scale), unit?
//   text        placeholder?, env?: a pattern (RegExp, any case). The variables of the environment with a matching name
//               show above the field; a click writes the name (never the value) into it. See checks.js.
//               folderPicker?: show a Pick folder… button next to the input.
//               workspaceRepo?: show a Clone / Sync button next to the input (clones into cache/<cacheSubdir>/<owner>/<name> and syncs skills.yaml).
//               homeWarn?, homeCacheKey?, gitUrlKey?, cacheSubdir?: warn when outside home and offer cloning to cache.
//   folder-list (an array of folders with forward slashes)
//   folder-map  (a table: an array of { name, folder }, 1 row for each name); placeholder?: of the name field
//               optionalFolder?, repoName?, homeWarn?, cacheSubdir?: allow empty folder (home cache) and warn outside home.
//   plugin-list the plugins of a mod that has a local Node helper: a switch, Update and Remove for each one, and Add.
//               helper: { data, server } (see helper-client.js). The helper answers plugins.list, plugins.inspect,
//               plugins.install, plugins.discard, plugins.enable and plugins.remove. It has no shared() key.
//   key         action: the keys.json action ("mod.open:mods-hub")
//   test        a button that tests settings: node <script> <action> <JSON of the shared keys in `keys`>. The script
//               prints 1 line of JSON, { text } or { error }. script: "mods/<mod>/….mjs"; button?: the text of the button
//   action      command, args?, button: the text of the button
//               overlay?: openOverlay options ({ mod, width, height, props }). The button then opens that
//               dialog and does not run the command: a command of a mod fails when no copy of it is on screen.

import { shared, setShared } from "herdr";
import { sameFolder, normFolder, isInsideHome, parseRepoSlug, normalizeFolderMap } from "./paths.js";

export { sameFolder, normFolder, isInsideHome, parseRepoSlug, normalizeFolderMap };

export const TYPES = ["bool", "enum", "number", "text", "folder-list", "folder-map", "key", "action", "plugin-list", "test"];

/** The valid fields of a `settings` list. Unknown types and fields without a key are left out. */
export function cleanFields(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((f) => f && typeof f === "object" && TYPES.includes(f.type) && typeof f.label === "string"
    && (f.type === "key" ? typeof f.action === "string"
      : f.type === "action" ? typeof f.command === "string"
      : f.type === "plugin-list" ? typeof f.helper?.data === "string" && /^mods\/[\w-]+\/[\w/-]+\.mjs$/.test(f.helper.server ?? "")
      : f.type === "test" ? typeof f.action === "string" && /^mods\/[\w-]+\/[\w/-]+\.mjs$/.test(f.script ?? "")
      : typeof f.key === "string" && f.key));
}

const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);

/** The stored value of a field, or undefined. */
function stored(f) {
  const v = shared(f.key);
  if (!f.path) return v;
  return isObject(v) ? v[f.path] : undefined;
}

/** The options of an `enum` field: the list in kit.json, then the ones that the mod wrote to `optionsKey`. */
export function optionsOf(f) {
  const own = f.options ?? [], more = f.optionsKey ? shared(f.optionsKey) : null;
  if (!Array.isArray(more)) return own;
  return [...own, ...more.filter((o) => o && typeof o.value === "string" && !own.some((x) => x.value === o.value))];
}

/** The value that the field shows: the stored value, else its default. */
export function readField(f) {
  const v = stored(f);
  switch (f.type) {
    case "bool":
      if (Array.isArray(f.values)) return v === f.values[0] ? true : v === f.values[1] ? false : f.default === true;
      return typeof v === "boolean" ? v : f.default === true;
    case "enum":
      return optionsOf(f).some((o) => o.value === v) ? v : (f.default ?? null);
    case "number": {
      const n = Number(v);
      return v != null && Number.isFinite(n) ? n : (f.default ?? 0);
    }
    case "text":
      return typeof v === "string" ? v : (f.default ?? "");
    case "folder-list":
      return Array.isArray(v) ? v.filter((p) => typeof p === "string") : [];
    case "folder-map":
      return normalizeFolderMap(v, { optionalFolder: Boolean(f.optionalFolder) });
    default:
      return v;
  }
}

/**
 * Writes the value of a field. Null or "" removes the key (or the property).
 * A property write merges into the object that is there, so its other
 * properties stay.
 */
export function writeField(f, value) {
  let v = value;
  if (f.type === "bool" && Array.isArray(f.values)) v = value ? f.values[0] : f.values[1];
  if (f.type === "number") {
    v = Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, Number(value)));
  }
  const unset = v === null || v === undefined || v === "";
  if (!f.path) {
    setShared(f.key, unset ? null : v);
    return;
  }
  const cur = shared(f.key);
  const obj = isObject(cur) ? { ...cur } : {};
  if (unset) delete obj[f.path];
  else obj[f.path] = v;
  setShared(f.key, obj);
}
