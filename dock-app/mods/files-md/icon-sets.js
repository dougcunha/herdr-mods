// Icon sets: a folder icon-sets/<id>/ of this mod with set.json and its pictures. A set replaces the line icons of the
// file types. No imports: the tests load this file in Node.
//
// set.json: { "name": "Windows 7",
//   "icons":      { "<icon name of kinds.js>": "<file>" },   folder, folder-open, folder-symlink, folder-junction, file, file-code, …
//   "extensions": { "<extension>": "<file>" },               wins over "icons": { "cs": "csharp.png" }
//   "names":      { "<file name>": "<file>" },               wins over "extensions": { "dockerfile": "docker.png" }
//   "overlays":   { "symlink": "<file>", "junction": "<file>" } }   drawn over the corner of the icon of a link

export const SET_KEY = "files-md.iconSet", SETS_KEY = "files-md.iconSets", SETS_DIR = "mods/files-md/icon-sets";
// The value of "no set" in the setting: the line icons of the mod.
export const DEFAULT_SET = "default";

export const validId = (id) => typeof id === "string" && /^[a-z0-9][a-z0-9_-]*$/i.test(id) && id !== DEFAULT_SET;
const picture = (file) => typeof file === "string" && /^[\w+-][\w.+-]*\.(png|svg|webp|jpe?g)$/i.test(file);

// The set of a set.json, or null when the text is not a set. Entries that are not a picture in the folder are left out.
export function readSet(id, text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!validId(id) || !raw || typeof raw !== "object") return null;
  const map = (value) => new Map(Object.entries(value && typeof value === "object" ? value : {})
    .filter(([, file]) => picture(file)).map(([key, file]) => [key.toLowerCase(), `${SETS_DIR}/${id}/${file}`]));
  const set = { id, name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : id,
    icons: map(raw.icons), extensions: map(raw.extensions), names: map(raw.names), overlays: map(raw.overlays) };
  return set.icons.size ? set : null;
}

// The picture of a row: { path, overlay }, or null when the set has none (then the line icon shows). A link that the set
// cannot mark has no picture, so a link never looks like a usual file or folder. `line`: the icon name of kindOf().
export function pictureOf(set, { name = "", dir = false, open = false, link = null, line = "file" }) {
  if (!set) return null;
  const overlay = link ? set.overlays.get(link) ?? null : null;
  if (dir) {
    const own = link ? set.icons.get(`folder-${link}`) : null;
    if (link && !own && !overlay) return null;
    const path = own ?? (open ? set.icons.get("folder-open") : null) ?? set.icons.get("folder");
    return path ? { path, overlay } : null;
  }
  if (link && !overlay) return null;
  const lower = name.toLowerCase();
  let path = set.names.get(lower);
  // The longest extension first: "a.d.ts" looks for "d.ts", then "ts".
  for (let at = lower.indexOf("."); !path && at >= 0; at = lower.indexOf(".", at + 1)) path = set.extensions.get(lower.slice(at + 1));
  path ??= set.icons.get(line) ?? set.icons.get("file");
  return path ? { path, overlay } : null;
}
