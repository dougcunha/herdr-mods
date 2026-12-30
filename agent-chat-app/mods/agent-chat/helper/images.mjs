import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const limit = 12 * 1024 * 1024;
const folder = "cache/agent-chat";

export function dimensions(b) {
  if (b.length < 24) return;
  if (b.toString("hex", 0, 8) === "89504e470d0a1a0a" && b.toString("ascii", 12, 16) === "IHDR")
    return ["png", b.readUInt32BE(16), b.readUInt32BE(20)];
  if (/^GIF8[79]a$/.test(b.toString("latin1", 0, 6))) return ["gif", b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") {
    const type = b.toString("latin1", 12, 16);
    if (type === "VP8X") return ["webp", 1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (type === "VP8 ") return ["webp", b.readUInt16LE(26) & 16383, b.readUInt16LE(28) & 16383];
    if (type === "VP8L") return ["webp", 1 + (b.readUInt32LE(21) & 16383), 1 + ((b.readUInt32LE(21) >>> 14) & 16383)];
  }
  if (b.readUInt16BE(0) !== 0xffd8) return;
  for (let i = 2; i + 9 < b.length && b[i] === 255;) {
    const marker = b[i + 1];
    if (marker === 255) { i++; continue; }
    if ([192, 193, 194, 195].includes(marker)) return ["jpg", b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    if (marker === 218) break;
    i += 2 + b.readUInt16BE(i + 2);
  }
}

function readImage(src, cwd, attachments) {
  const embedded = attachments.get(src);
  if (embedded) return Buffer.from(embedded, "base64");
  const path = /^file:/i.test(src) ? fileURLToPath(src) : decodeURIComponent(src);
  if (!/\.(?:png|jpe?g|gif|webp)$/i.test(path) || /^(?:[\\/]{2}|[a-z][\w+.-]+:)/i.test(path)) return;
  if (!isAbsolute(path) && !isAbsolute(cwd)) return;
  const file = resolve(cwd, path);
  if (/^[\\/]{2}/.test(file)) return;
  const stat = statSync(file);
  if (stat.isFile() && stat.size <= limit) return readFileSync(file);
}

function sweep(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    if (!/^[a-f0-9]{64}\.(png|jpg|gif|webp)$/.test(name)) continue;
    const file = join(dir, name);
    try { files.push({ file, ...statSync(file) }); } catch {}
  }
  let size = 0;
  for (const f of files.sort((a, b) => b.mtimeMs - a.mtimeMs)) {
    size += f.size;
    if (size > 128 * 1024 * 1024 || Date.now() - f.mtimeMs > 7 * 86400000) {
      try { unlinkSync(f.file); } catch {}
    }
  }
}

// Keep attachment bytes out of the transcript and only stage the visible page.
export function pageImages(home) {
  const attachments = new Map();
  function attach(uri) {
    if (typeof uri !== "string" || uri.length > limit * 4 / 3 + 64 || !/^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(uri)) return "[image]";
    const key = "attachment:" + attachments.size;
    attachments.set(key, uri.slice(uri.indexOf(",") + 1));
    return "![Image](" + key + ")";
  }
  function stage(items, cwd = "") {
    const dir = join(home, folder);
    let remaining = 12, budget = limit * 2, ready = false;
    for (const item of items) {
      if (item.kind === "tool" || !item.text.includes("![")) continue;
      const parts = [];
      let start = 0;
      // Skip fenced blocks and inline code. Allow one nested pair in file names.
      const syntax = /^(?:\x60{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^(?:\x60{3,}|~{3,})[ \t]*$|(?![\s\S]))|\x60[^\x60\n]*\x60|!\[([^\]\n]*)\]\((<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))+)\)/gm;
      for (const match of item.text.matchAll(syntax)) {
        if (!match[2] || item.text[match.index - 1] === "\\") continue;
        if (remaining-- <= 0) break;
        try {
          const b = readImage(match[2].trim().replace(/^<|>$/g, ""), cwd, attachments);
          if (!b || b.length > limit || b.length > budget) continue;
          const [ext, width, height] = dimensions(b) ?? [];
          if (!width || !height || width * height > 25000000 || Math.max(width, height) > 16384) continue;
          if (!ready) {
            mkdirSync(dir, { recursive: true, mode: 0o700 });
            sweep(dir);
            ready = true;
          }
          const name = createHash("sha256").update(b).digest("hex") + "." + ext;
          try { writeFileSync(join(dir, name), b, { flag: "wx", mode: 0o600 }); }
          catch (e) { if (e.code !== "EEXIST") throw e; }
          budget -= b.length;
          if (match.index > start) parts.push({ text: item.text.slice(start, match.index) });
          parts.push({ path: folder + "/" + name, width, height, label: match[1] });
          start = match.index + match[0].length;
        } catch { /* Keep the original Markdown when a file is unavailable. */ }
      }
      if (parts.length) {
        if (start < item.text.length) parts.push({ text: item.text.slice(start) });
        item.parts = parts;
      }
    }
  }
  return { attach, stage };
}
