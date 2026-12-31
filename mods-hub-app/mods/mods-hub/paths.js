// Pure path and repo-slug helpers for mods-hub Settings. No imports so Node tests can import directly.

/** Folders in one form, to compare them. */
export const sameFolder = (p) => String(p || "").replace(/\\/g, "/").replace(/([^:/])\/+$/, "$1").toLowerCase();

/** A folder as it is saved: forward slashes, no trailing slash (a drive root keeps it). */
export const normFolder = (p) => String(p || "").trim().replace(/\\/g, "/").replace(/([^:/])\/+$/, "$1");

/** True when `folder` is empty, `~`-prefixed, or located inside `homeDir` (boundary-safe). */
export function isInsideHome(folder, homeDir) {
  const raw = String(folder ?? "").trim();
  const base = String(homeDir ?? "").trim();
  if (!raw || !base) return true;
  if (raw === "~" || raw.startsWith("~/") || raw.startsWith("~\\")) return true;
  let f = normFolder(raw);
  let h = normFolder(base);
  if (/^[a-z]:/i.test(h)) {
    f = f.toLowerCase();
    h = h.toLowerCase();
  }
  return f === h || f.startsWith(`${h}/`);
}

/** Parses `owner/name` or a GitHub URL into `owner/name`, or null when invalid. */
export function parseRepoSlug(value) {
  const s = String(value ?? "").trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  const m = /^(?:(?:https?:\/\/|ssh:\/\/git@|git@)?github\.com[:/])?([^/:]+)\/([^/:]+)$/i.exec(s);
  return m && [m[1], m[2]].every((p) => /^[A-Za-z0-9_][\w.-]*$/.test(p)) ? `${m[1]}/${m[2]}` : null;
}

/** Filters and normalizes a `folder-map` array value. */
export function normalizeFolderMap(value, { optionalFolder = false } = {}) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r) => r && typeof r.name === "string" && r.name
      && (optionalFolder ? (r.folder == null || typeof r.folder === "string") : (typeof r.folder === "string" && r.folder)))
    .map((r) => ({ name: r.name, folder: typeof r.folder === "string" ? r.folder : "" }));
}
