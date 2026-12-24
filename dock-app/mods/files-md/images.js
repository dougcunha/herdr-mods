import { exec, window, appHome } from "herdr";
import { quote } from "./disk.js";

// Image preview. image() only loads paths inside the app folder, so the file is copied to
// data/files-md/ first (as the image-viewer mod does). The copy is deleted when another file
// opens or the panel closes; copies older than 1 day (after a crash) are deleted at start.
export const IMAGE_DIR = "data/files-md", IMAGE_MAX = 64 * 1024 * 1024;
export const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8];
export const kb = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
export const hash = s => { let h = 5381; for (const c of s) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return h.toString(36); };
// Copies `src` to `dst`. Returns { bytes, w, h } (w and h are 0 when unknown: SVG, WebP, macOS, Linux) or { big }.
export async function stageImage(src, dst) {
  if (window()?.platform === "windows") {
    const r = await exec("powershell", ["-NoProfile", "-Command", "& { param($s,$d) $i = Get-Item -LiteralPath $s -ErrorAction Stop; if ($i.Length -gt " + IMAGE_MAX + ") { 'big ' + $i.Length; return };"
      + " New-Item -ItemType Directory -Force (Split-Path $d) | Out-Null; Copy-Item -LiteralPath $s -Destination $d -Force;"
      + " $w = 0; $h = 0; try { Add-Type -AssemblyName System.Drawing; $m = [System.Drawing.Image]::FromFile($d); $w = $m.Width; $h = $m.Height; $m.Dispose() } catch {};"
      + " '' + $i.Length + ' ' + $w + ' ' + $h } " + quote(src) + " " + quote(dst)]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot read this file");
    return parseStage(r.stdout);
  }
  const r = await exec("sh", ["-c", 'n=$(wc -c < "$1") || exit 1; if [ "$n" -gt ' + IMAGE_MAX + ' ]; then echo "big $n"; exit 0; fi; mkdir -p "$(dirname "$2")" && cp "$1" "$2" && echo "$n 0 0"', "image", src, dst]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot read this file");
  return parseStage(r.stdout);
}
function parseStage(out) {
  const [a, w, h] = out.trim().split(/\s+/);
  return a === "big" ? { big: Number(w) } : { bytes: Number(a), w: Number(w) || 0, h: Number(h) || 0 };
}
export function removeFile(path) {
  return (window()?.platform === "windows"
    ? exec("powershell", ["-NoProfile", "-Command", "Remove-Item -LiteralPath " + quote(path) + " -Force -ErrorAction SilentlyContinue"])
    : exec("rm", ["-f", path])).catch(() => null);
}
export function sweepImages() {
  const dir = `${appHome()}/${IMAGE_DIR}`;
  return (window()?.platform === "windows"
    ? exec("powershell", ["-NoProfile", "-Command", "Get-ChildItem -LiteralPath " + quote(dir) + " -File -ErrorAction SilentlyContinue | Where-Object LastWriteTime -lt (Get-Date).AddDays(-1) | Remove-Item -Force -ErrorAction SilentlyContinue"])
    // Through sh: a bare "find" can be Windows' find.exe, which waits for input (seen in herdr-app check).
    : exec("sh", ["-c", 'find "$1" -type f -mtime +1 -delete 2>/dev/null; exit 0', "sweep", dir])).catch(() => null);
}
