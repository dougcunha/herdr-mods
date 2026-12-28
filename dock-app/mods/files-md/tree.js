// The folder tree as data: paths, visible rows, the breadcrumb, and the place that the person left.
// Paths are relative to the root and use "/"; "" is the root. No imports: the tests load this file in Node.

export const parentOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);
export const inside = (path, folder) => path === folder || path.startsWith(folder + "/");

// The absolute path of a relative one. The root of a drive ("D:/") or of a disk ("/") already ends with "/".
export const joinRoot = (root, path) => (path ? `${/[\\/]$/.test(root) ? root : `${root}/`}${path}` : root);

// The folder above an absolute folder: { root, name }, where `name` is the folder that it leaves. null at the top (a
// drive, a network share, "/"). "\" separates folders only in a Windows path: on Unix a name can have it.
export function aboveRoot(folder) {
  let path = String(folder ?? "").trim();
  const drive = /^[A-Za-z]:([\\/]|$)/.test(path), share = /^[\\/]{2}[^\\/]/.test(path);
  if (drive || share) path = path.replaceAll("\\", "/");
  path = path.replace(/\/+$/, "");
  if (!drive && !path.startsWith("/")) return null;
  const at = path.lastIndexOf("/"), name = path.slice(at + 1);
  if (at < 0 || !name || share && path.split("/").length <= 4) return null;
  return { root: at === 0 ? "/" : drive && at === 2 ? path.slice(0, 3) : path.slice(0, at), name };
}

// The folders above `path`, from the top: "a/b/c" gives ["a", "a/b"].
export function ancestorsOf(path) {
  const parts = path.split("/");
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

// The rows of the tree in the order on the screen: [{ entry, path, depth }].
// entries: Map of folder -> [{ name, dir }]; open: Set of the open folders.
export function treeRows(entries, open, max = 5000, prefix = "", depth = 0, out = []) {
  if (depth > 40) return out;
  for (const entry of entries.get(prefix) ?? []) {
    if (out.length >= max) break;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    out.push({ entry, path, depth });
    if (entry.dir && open.has(path)) treeRows(entries, open, max, path, depth + 1, out);
  }
  return out;
}

// The row that is `delta` rows from the row of `path`. A path that is not on the screen counts as its nearest folder
// that is; with no path, down starts at the first row and up at the last one.
export function stepRow(rows, path, delta) {
  if (!rows.length) return null;
  let at = -1;
  for (let p = path; p && at < 0; p = parentOf(p)) at = rows.findIndex((r) => r.path === p);
  if (at < 0) at = delta > 0 ? -1 : rows.length;
  return rows[Math.max(0, Math.min(rows.length - 1, at + delta))];
}

// The parts of the breadcrumb after the root. A long path keeps its last parts: at most `max`, and only as many as fit in
// `chars` letters (3 more for each arrow), but always the last one. "…" goes to the folder above them.
export function crumbsOf(path, max = 6, chars = Infinity) {
  if (!path) return [];
  const all = [...ancestorsOf(path), path].map((p) => ({ path: p, label: nameOf(p) }));
  let from = all.length - 1, used = all[from].label.length;
  while (from > 0 && all.length - from < max && used + all[from - 1].label.length + 3 <= chars) used += all[--from].label.length + 3;
  return from ? [{ path: all[from - 1].path, label: "…" }, ...all.slice(from)] : all;
}

// The place that the person left in each root: { folders: [open folders], sel: { path, dir } | null, open: a file preview was open }.
// A panel in a dialog is a new copy each time, so the place is kept in a shared value: { [machine|root]: place }.
const ROOTS = 20, FOLDERS = 60;
const placeKey = (cwd, on) => `${on ?? ""}|${String(cwd ?? "").replace(/\\/g, "/")}`;

export function placeOf(all, cwd, on) {
  const place = cwd && all && typeof all === "object" ? all[placeKey(cwd, on)] : null;
  if (!place || typeof place !== "object") return null;
  const sel = typeof place.sel?.path === "string" ? { path: place.sel.path, dir: place.sel.dir === true } : null;
  return { folders: Array.isArray(place.folders) ? place.folders.filter((f) => typeof f === "string") : [], sel, open: place.open === true };
}

// A new object with this place as the newest one. The oldest roots go when there are too many.
export function withPlace(all, cwd, on, place) {
  const key = placeKey(cwd, on), rest = Object.entries(all && typeof all === "object" ? all : {}).filter(([k]) => k !== key);
  return Object.fromEntries([...rest.slice(-(ROOTS - 1)), [key, { ...place, folders: [...place.folders].slice(-FOLDERS) }]]);
}
