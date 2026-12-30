import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, lstatSync, unlinkSync, writeFileSync, openSync, readSync, closeSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dimensions } from "./images.mjs";
import { resolveHost } from "./remote.mjs";

const folder = "cache/agent-chat-files";
const max = 20 * 1024 * 1024;
const options = { windowsHide: true, timeout: 10000, maxBuffer: max, stdio: ["pipe", "pipe", "pipe"] };
const safe = /^[a-f0-9-]{36}-[^/\\\x00-\x1f]+$/;

function clipboard(tmp) {
  if (process.platform === "win32") {
    const script = [
      "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
      "Add-Type -AssemblyName System.Windows.Forms",
      "$clip=[Windows.Forms.Clipboard]",
      "if ($clip::ContainsFileDropList()) { ConvertTo-Json -Compress -InputObject @($clip::GetFileDropList()) }",
      "elseif ($clip::ContainsImage()) { $img=$clip::GetImage(); try { $img.Save($env:CHAT_PNG,[Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() } }",
    ].join("\n");
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command", script],
      { ...options, env: { ...process.env, CHAT_PNG: tmp } }).toString().trim();
    if (out) return JSON.parse(out);
  } else if (process.platform === "darwin") {
    const script = [
      "on run argv", "try", "return POSIX path of (the clipboard as alias)", "end try",
      "set pic to the clipboard as «class PNGf»", "set f to open for access POSIX file (item 1 of argv) with write permission",
      "write pic to f", "close access f", "end run",
    ].join("\n");
    const path = execFileSync("osascript", ["-e", script, tmp], options).toString().trim();
    if (path) return [path];
  } else {
    for (const type of ["text/uri-list", "image/png"]) {
      for (const [cmd, args] of [["wl-paste", ["--no-newline", "--type", type]], ["xclip", ["-selection", "clipboard", "-o", "-t", type]]]) {
        let bytes;
        try { bytes = execFileSync(cmd, args, options); } catch { continue; }
        if (!bytes.length) continue;
        if (type === "text/uri-list") return bytes.toString().split(/\r?\n/).filter(s => s.startsWith("file://")).map(s => fileURLToPath(s));
        writeFileSync(tmp, bytes, { mode: 0o600, flag: "wx" });
        return [tmp];
      }
    }
  }
  return [tmp];
}

function snapshot(dir, path, name, remaining) {
  if (typeof path !== "string" || !isAbsolute(path) || /[\x00-\x1f]/.test(path)) throw Error("Choose a local file.");
  const stat = lstatSync(path);
  if (!stat.isFile()) throw Error("Choose individual files, without folders or links.");
  if (stat.size > max || stat.size > remaining) throw Error("Limit: 20 MiB per file and 40 MiB per message.");
  const bytes = Buffer.alloc(stat.size);
  const fd = openSync(path, "r");
  try {
    let offset = 0;
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset);
      if (!n) throw Error("File changed while attaching. Try again.");
      offset += n;
    }
  } finally { closeSync(fd); }
  const id = randomUUID() + "-" + name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(-64);
  let preview = false;
  try {
    const [ext, w, h] = dimensions(bytes) || [];
    preview = !!(w && h && w * h <= 25000000 && Math.max(w, h) <= 16384 && new RegExp("\\." + (ext === "jpg" ? "jpe?g" : ext) + "$", "i").test(name));
  } catch {}
  writeFileSync(join(dir, id), bytes, { flag: "wx", mode: 0o600 });
  return { id, name, size: bytes.length, path: join(dir, id), preview: preview ? folder + "/" + id : null };
}

export function stage(home, { paths, count = 0, size = 0, paste = false }) {
  const dir = join(home, folder);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const id of readdirSync(dir)) {
    if (!safe.test(id)) continue;
    const path = join(dir, id);
    try { if (Date.now() - statSync(path).mtimeMs > 7 * 86400000) unlinkSync(path); } catch {}
  }
  const tmp = join(dir, randomUUID() + "-clipboard.png"), files = [];
  try {
    if (paste) {
      try { paths = clipboard(tmp); if (paths[0] === tmp) statSync(tmp); }
      catch { throw Error("No supported clipboard image or file. Use Attach or drop files here."); }
    }
    if (!paths?.length || paths.length + count > 8) throw Error("Choose up to 8 files per message.");
    for (const path of paths) {
      const f = snapshot(dir, path, path === tmp ? "Clipboard.png" : basename(path), max * 2 - size);
      size += f.size;
      files.push(f);
    }
    return files;
  } catch (e) {
    for (const f of files) try { unlinkSync(f.path); } catch {}
    throw e;
  } finally { if (paste) try { unlinkSync(tmp); } catch {} }
}

// Standalone chats have no terminal address for hc put. Stream to a private
// temporary directory on the same Herdr host used by the standalone agent.
function receive() {
  const fs = require("node:fs"), path = require("node:path");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "agent-chat-"));
  const file = path.join(dir, path.basename(process.argv[1]));
  fs.writeFileSync(file, fs.readFileSync(0), { flag: "wx", mode: 0o600 });
  console.log(JSON.stringify({ path: file, bytes: fs.statSync(file).size }));
}

export async function run(home, request) {
  if (!request.ids) return stage(home, request);
  const paths = [];
  if (request.machine) await resolveHost(request.machine, request.host);
  for (const id of request.ids) {
    if (!safe.test(id)) throw Error("Invalid attachment.");
    const path = join(home, folder, id);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > max) throw Error("Attach this file again.");
    if (!request.machine) { paths.push(path); continue; }
    const result = JSON.parse(execFileSync("hc", ["exec", "-i", "--on", request.machine, "node", "-e", "(" + receive.toString() + ")()", id],
      { ...options, input: readFileSync(path), timeout: 60000 }));
    if (result.bytes !== stat.size || !result.path) throw Error("Incomplete attachment transfer.");
    paths.push(result.path);
  }
  return paths;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { console.log(JSON.stringify(await run(fileURLToPath(new URL("../../../", import.meta.url)), JSON.parse(process.argv[2])))); }
  catch (e) { console.log(JSON.stringify({ error: e.status != null ? "Could not transfer attachments." : e.message })); }
}
