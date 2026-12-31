#!/usr/bin/env node
// Makes an icon set for files-md from an icon theme of Linux (freedesktop names: places/folder.svg, mimetypes/text-plain.svg).
// It draws each SVG as a small PNG with resvg (https://github.com/linebender/resvg), because some themes have SVG files of 2 MB.
//
// Usage: node dock-app/tools/import-icon-set.mjs <folder with "places" and "mimetypes"> <id> "<name>" [output folder]
// The output is ~/.config/herdr-app/mods/files-md/icon-sets by default. Read the license of the theme before you share a set.

import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { readSet, validId } from "../mods/files-md/icon-sets.js";

// The rows show 16 to 18 px. Herdr makes a larger picture smaller without smoothing, so its details break.
const HEIGHT = 32, AT_ONCE = 6;
const mime = (...names) => names.map((n) => `mimetypes/${n}`);

// What to look for, best first. The first name that the theme has wins.
const ICONS = {
  "folder": ["places/folder"], "folder-open": ["places/folder-open"],
  "folder-symlink": ["places/folder"], "folder-junction": ["places/folder-blue", "places/folder-remote"],
  "file": mime("text-plain", "unknown"), "file-text": mime("text-plain"), "file-code": mime("text-x-script", "text-x-generic"),
  "file-lock": mime("application-pgp-encrypted", "application-x-conf"), "file-key": mime("application-x-pem-key", "application-pgp-keys"),
  "file-markdown": mime("text-markdown", "text-x-markdown"), "file-json": mime("application-json"),
  "file-terminal": mime("application-x-shellscript", "text-x-script"), "file-database": mime("application-sql", "application-vnd.sqlite3"),
  "file-image": mime("image-x-generic"), "file-table": mime("text-csv", "application-vnd.ms-excel"),
  "file-archive": mime("application-zip", "package-x-generic"), "file-music": mime("audio-x-generic"), "file-video": mime("video-x-generic"),
  "file-font": mime("application-x-font-ttf", "font-x-generic"), "file-config": mime("application-x-conf", "text-x-cfg", "application-x-ini"),
};
const EXTENSIONS = {
  "js mjs cjs jsx": mime("text-javascript", "application-javascript"), "cs": mime("text-x-csharp"), "py pyw": mime("text-x-python"),
  "rs": mime("text-x-rust", "text-rust"), "go": mime("text-x-go"), "java": mime("text-x-java"), "kt kts": mime("text-x-kotlin"), "scala": mime("text-x-scala"),
  "c": mime("text-x-csrc"), "cc cpp cxx": mime("text-x-c++src"), "h": mime("text-x-chdr"), "hpp": mime("text-x-c++hdr"),
  "php": mime("application-x-php"), "rb": mime("application-x-ruby"), "lua": mime("text-x-lua"), "dart": mime("text-x-dart"),
  "html htm": mime("text-html"), "css": mime("text-css"), "scss": mime("text-x-scss"), "sass": mime("text-x-sass"),
  "xml xaml csproj props": mime("text-xml", "application-xml"), "bat cmd": mime("application-x-bat"), "vbs": mime("application-x-vbs"),
  "sqlite sqlite3 db": mime("application-vnd.sqlite3"), "svg": mime("image-svg+xml"), "7z": mime("application-x-7z-compressed"),
  "xls xlsx ods": mime("application-vnd.ms-excel"), "doc docx": mime("application-msword"), "pdf": mime("application-pdf"),
  "ini": mime("application-x-ini"), "toml": mime("application-toml"), "log": mime("text-x-log"),
  "crt cer": mime("application-pkix-cert"), "exe": mime("application-x-ms-dos-executable"), "dll so dylib": mime("application-x-dll", "application-x-sharedlib"),
};
const NAMES = { "dockerfile": mime("text-dockerfile"), "makefile": mime("text-x-makefile") };
const OVERLAYS = { "symlink": ["emblems/emblem-symbolic-link-07", "emblems/emblem-symbolic-link"], "junction": ["emblems/emblem-symbolic-link-07", "emblems/emblem-symbolic-link"] };

const [source, id, name, out = join(homedir(), ".config/herdr-app/mods/files-md/icon-sets")] = process.argv.slice(2);
if (!source || !validId(id) || !name) { console.error('Usage: node import-icon-set.mjs <theme folder> <id> "<name>" [output folder]'); process.exit(2); }
const theme = resolve(source), target = join(resolve(out), id);
if (!existsSync(join(theme, "mimetypes"))) { console.error(`${theme} has no "mimetypes" folder`); process.exit(1); }
mkdirSync(target, { recursive: true });

const files = new Map(), missing = []; // svg of the theme -> png of the set
const find = (key, names) => {
  const svg = names.map((n) => join(theme, `${n}.svg`)).find((p) => existsSync(p) && statSync(p).isFile());
  if (!svg) { missing.push(key); return null; }
  if (!files.has(svg)) files.set(svg, `${basename(svg, ".svg")}.png`);
  return svg;
};
const pick = (table) => Object.entries(table).flatMap(([keys, names]) => {
  const svg = find(keys, names);
  return svg ? keys.split(" ").map((key) => [key, svg]) : [];
});
const parts = { icons: pick(ICONS), extensions: pick(EXTENSIONS), names: pick(NAMES), overlays: pick(OVERLAYS) };

const run = promisify(execFile), queue = [...files], failed = new Set();
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const [svg, png] = job;
    // Only the drawing, without the empty space around it: the icons are small on the screen.
    try { await run("resvg", ["--export-area-drawing", "-h", String(HEIGHT), svg, join(target, png)], { timeout: 30000 }); }
    catch (e) {
      if (e.code === "ENOENT") { console.error("resvg is not installed. See https://github.com/linebender/resvg/releases"); process.exit(1); }
      failed.add(svg); console.error(`Cannot draw ${svg}: ${String(e.stderr || e.message).trim()}`);
    }
  }
}));
const set = { name };
for (const [part, list] of Object.entries(parts)) set[part] = Object.fromEntries(list.filter(([, svg]) => !failed.has(svg)).map(([key, svg]) => [key, files.get(svg)]));
// The license and the credits of the theme go with the pictures.
for (const folder of [theme, dirname(theme)]) for (const file of readdirSync(folder)) if (/^(copying|licen[cs]e|authors)(\.\w+)?$/i.test(file)) copyFileSync(join(folder, file), join(target, file));
const text = JSON.stringify(set, null, 2) + "\n";
if (!readSet(id, text)) { console.error("The theme gave no icons"); process.exit(1); }
writeFileSync(join(target, "set.json"), text);
console.log(`${target}: ${files.size - failed.size} pictures.${missing.length ? ` Not in the theme: ${missing.join(", ")}.` : ""}`);
