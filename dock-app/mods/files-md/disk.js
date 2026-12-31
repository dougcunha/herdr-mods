// Lists folders and files, here or on another machine.
import { exec, window } from "herdr";
import { cmdEntries } from "./links.js";

// PowerShell also takes the curly quotes ‘ ’ ‚ ‛ as single quotes: they are doubled too.
export const quote = s => "'" + s.replace(/['\u2018-\u201B]/g, "$&$&") + "'";

// The folders and files of several folders, in one program: [{ entries: [{ name, dir, link, target }] } | { error }], one for each path.
// `link` ("symlink" or "junction") is only on a link; `target` too, but sh does not give it (1 more program for each link).
const LIST_TIMEOUT = 15000; // ms
const BATCH = 40; // folders in one command line: Windows allows 32,767 characters
export async function directories(paths, on) {
  if (!on && window()?.platform === "windows") return windowsFolders(paths);
  return listAll(paths, on);
}

// Local folders on Windows: cmd needs about 0.15 s, PowerShell in more than 1 s. The folder is the working folder of
// cmd, so its path needs no quotes. PowerShell reads what cmd cannot: a network path, a long path and an error (it has
// the text of the error). A folder link with no target shows as a folder here: a check of each link costs too much.
async function windowsFolders(paths) {
  const out = [];
  for (let i = 0; i < paths.length; i += 8) out.push(...await Promise.all(paths.slice(i, i + 8).map(cmdFolder)));
  const rest = paths.filter((_, i) => !out[i]);
  if (rest.length) { const lists = await listAll(rest, null); return out.map(l => l ?? lists.shift()); }
  return out;
}

async function cmdFolder(path) {
  if (/^[\\/]{2}/.test(path)) return null;
  // The folders, a line with ":" (no name can have it), then the files, ":" and the links with
  // their type and target. cmd reads its code page only when it starts, so a second cmd ("^" gives it the whole line)
  // writes the names as UTF-8.
  const r = await exec("cmd", ["/d", "/c", "chcp 65001>nul&&cmd /d /c dir /b /ad 2^>nul^&echo :^&dir /b /a-d 2^>nul^&echo :^&dir /al 2^>nul"], { cwd: path, timeout: LIST_TIMEOUT }).catch(e => ({ failed: String(e?.message ?? e) }));
  if (r.failed) return /time/i.test(r.failed) ? { error: r.failed } : null;
  const entries = cmdEntries(r.stdout);
  if (!entries) return null;
  if (entries.length) return { entries };
  // No names: an empty folder, or no access. Without /b, dir finds "." and ".." in a folder that it can read.
  const empty = await exec("cmd", ["/d", "/c", "dir /a >nul 2>nul&&echo ok"], { cwd: path, timeout: LIST_TIMEOUT }).catch(() => null);
  return empty?.stdout.trim() === "ok" ? { entries } : null;
}

async function listAll(paths, on) {
  const out = [];
  for (let i = 0; i < paths.length; i += BATCH) {
    const batch = paths.slice(i, i + BATCH);
    // 1 slow folder (a network folder that is offline) must not hide the others: then each one gets its own program.
    try { out.push(...await listBatch(batch, on)); }
    catch (e) {
      if (batch.length === 1) throw e;
      out.push(...await Promise.all(batch.map(p => listBatch([p], on).then(r => r[0], e => ({ error: String(e?.message ?? e) })))));
    }
  }
  return out;
}

async function listBatch(paths, on) {
  // As in Herdr's files mod (0.1.16). Also used for a remote Windows machine, which has no sh.
  const windowsList = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($list) $all = @(foreach ($p in $list) { try { @{ e = @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))); link=[string]$(if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) { switch ($_.LinkType) { 'Junction' { 'junction' } 'SymbolicLink' { 'symlink' } } }); target=[string]@($_.Target)[0] } }) } } catch { @{ x = $_.Exception.Message } } }); ConvertTo-Json -Compress -Depth 4 -InputObject $all } @(" + paths.map(quote).join(",") + ")"], { on, timeout: LIST_TIMEOUT });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    return JSON.parse(r.stdout).map((d) => (d.e ? { entries: d.e } : { error: d.x || "Cannot list this folder" }));
  };
  if (!on && window()?.platform === "windows") return windowsList();
  // Pairs of fields that end with a null byte: ">" starts a folder ("1": it can be listed), "d" and "f" are its entries,
  // "dl" and "fl" the ones that are symbolic links.
  const script = 'for q in "$@"; do if [ -d "$q" ] && [ -r "$q" ]; then ok=1; else ok=0; fi; printf ">\\0%s\\0" "$ok"; [ "$ok" = 1 ] || continue; n=0; for p in "$q"/* "$q"/.[!.]* "$q"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; [ -L "$p" ] && kind=${kind}l; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; done; exit 0';
  let r;
  try { r = await exec("sh", ["-c", script, "files", ...paths], { on, timeout: LIST_TIMEOUT }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsList();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    if (fields[i] === ">") out.push(fields[i + 1] === "1" ? { entries: [] } : { error: "Cannot list this folder" });
    else out.at(-1)?.entries?.push({ name: fields[i + 1], dir: fields[i][0] === "d", ...(fields[i][1] === "l" ? { link: "symlink" } : {}) });
  }
  return out;
}

export async function directory(path, on) {
  const [list] = await directories([path], on);
  if (!list?.entries) throw new Error(list?.error || "Cannot list this folder");
  return list.entries;
}

// Every file and folder under the root, for the filter: relative paths with "/", folders first
// marked by `dir`. In a Git work tree, `git ls-files` gives the files that Git sees (no ignored
// files); else a recursive listing that skips .git and node_modules. At most INDEX_MAX entries.
export const INDEX_MAX = 20000, RESULTS_MAX = 200;
export async function fileIndex(root, on) {
  const out = new Map(); // path -> dir
  const add = (path, dir) => {
    if (!path || out.has(path) || out.size >= INDEX_MAX) return;
    // The folders of a path are entries too, so a folder can be found by its name.
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) { const p = parts.slice(0, i).join("/"); if (!out.has(p)) out.set(p, true); }
    out.set(path, dir);
  };
  const git = await exec("git", ["--no-optional-locks", "-c", "core.quotepath=off", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, on }).catch(() => null);
  if (git?.code === 0) {
    for (const path of git.stdout.split("\0")) { if (out.size >= INDEX_MAX) break; add(path, false); }
  } else if (!on && window()?.platform === "windows") {
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) $n = (Get-Item -LiteralPath $p).FullName.TrimEnd('\\').Length + 1; function Walk($d) { foreach ($i in Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue) { if ($i.Name -eq '.git' -or $i.Name -eq 'node_modules') { continue }; if ($i.PSIsContainer) { 'd' + $i.FullName.Substring($n); if (-not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Walk $i.FullName } } else { 'f' + $i.FullName.Substring($n) } } }; Walk $p | Select-Object -First " + INDEX_MAX + " } " + quote(root)]);
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    for (const line of r.stdout.split(/\r?\n/)) if (line) add(line.slice(1).replaceAll("\\", "/"), line[0] === "d");
  } else {
    const r = await exec("sh", ["-c", 'cd "$1" && find . \\( -name .git -o -name node_modules \\) -prune -o -type d -exec printf "d%s\\n" {} + -o -print | head -n "$2"', "files", root, String(INDEX_MAX + 1)], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    for (const line of r.stdout.split("\n")) {
      const dir = line.startsWith("d./"), path = line.slice(dir ? 3 : 2);
      if (line !== "d." && path) add(path, dir);
    }
  }
  return [...out].map(([path, dir]) => {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return { path, name, dir, lowerPath: path.toLowerCase(), lowerName: name.toLowerCase() };
  });
}
