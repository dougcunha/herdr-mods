// Herdr has no partial read API. Use one local Node process for a batch of new sessions.
// Return only matching metadata, never instructions or other fields from the first record.
const SCRIPT = String.raw`
const fs = require("node:fs");
function header(file) {
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.allocUnsafe(16384);
    const parts = [];
    for (;;) {
      const n = fs.readSync(fd, buf);
      if (!n) break;
      const chunk = buf.subarray(0, n);
      const end = chunk.indexOf(10);
      parts.push(Buffer.from(end < 0 ? chunk : chunk.subarray(0, end)));
      if (end >= 0) break;
    }
    const { type, payload } = JSON.parse(Buffer.concat(parts).toString("utf8"));
    const { id, cwd, timestamp, originator, thread_source } = payload;
    return { type, payload: { id, cwd, timestamp, originator, thread_source } };
  } finally { fs.closeSync(fd); }
}
process.stdout.write(JSON.stringify(JSON.parse(process.argv[1]).map((path) => {
  try { return header(path); } catch { return null; }
})));
`;

export async function readHeaders(paths, exec, readFile, remember) {
  for (let i = 0; i < paths.length;) {
    const batch = [];
    let length = 0;
    while (i < paths.length && length < 8000) {
      const path = paths[i++];
      batch.push(path);
      length += JSON.stringify(path).length + 1;
    }
    try {
      const result = await exec("node", ["-e", SCRIPT, JSON.stringify(batch)], { timeout: 10000 });
      if (result.code === 0) {
        const rows = JSON.parse(result.stdout);
        batch.forEach((path, index) => remember(path, rows[index]));
        continue;
      }
    } catch { /* Node is optional. */ }
    for (const path of batch) {
      try {
        const text = await readFile(path, "utf8");
        const end = text.indexOf("\n");
        remember(path, JSON.parse(end < 0 ? text : text.slice(0, end)));
      } catch { /* A new file can still be incomplete. */ }
    }
  }
}
