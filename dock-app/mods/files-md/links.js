// Symbolic links and junctions in the lists of `cmd`. No imports: the tests load this file in Node.

// The lines of cmdFolder (disk.js): the folders, ":", the files, ":", then `dir /al`. A name cannot have ":".
// Gives [{ name, dir, link, target }], where `link` ("symlink" or "junction") and `target` are only on links. null: the output is not complete.
export function cmdEntries(stdout) {
  const lines = stdout.split(/\r?\n/), files = lines.indexOf(":"), links = lines.indexOf(":", files + 1);
  if (files < 0 || links < 0) return null;
  const entries = lines.slice(0, links).map((name, i) => ({ name, dir: i < files })).filter((e, i) => e.name && i !== files && e.name !== ".git");
  for (const line of lines.slice(links + 1)) {
    // "31/12/2026  15:57    <JUNCTION>     name [target]". Windows does not translate these words. Other reparse
    // points (OneDrive's folders) show as <DIR>, and they are not links for the person.
    const m = /<(JUNCTION|SYMLINKD?)>\s+(.*)$/.exec(line);
    if (!m) continue;
    // A name can have " [" too: the longest name that fits is the right one.
    let entry = null;
    for (const e of entries) if (m[2].startsWith(`${e.name} [`) && e.name.length > (entry?.name.length ?? 0)) entry = e;
    if (!entry) continue;
    entry.link = m[1] === "JUNCTION" ? "junction" : "symlink";
    entry.target = m[2].slice(entry.name.length + 2).replace(/\]$/, "").replace(/^\\\?\?\\/, "");
  }
  return entries;
}

// The tooltip of a link, or null for a usual file or folder. sh gives no target.
export function linkTip({ link, target }) {
  if (!link) return null;
  return (link === "junction" ? "Junction" : "Symbolic link") + (target ? ` → ${target}` : "");
}
