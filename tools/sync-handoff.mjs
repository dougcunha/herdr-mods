// Copies the parts of handoff that session-hub uses too: the readers of the sessions, the accounts, the
// places and the look. `--check`: copies nothing, and exits with 1 when a copy differs from the source.
//
//   node tools/sync-handoff.mjs [--check]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FROM = join(root, "handoff-app/mods/handoff"), TO = join(root, "session-hub-app/mods/session-hub");
const FILES = ["engine/readers.mjs", "accounts.js", "places.js", "ui.js"];

const check = process.argv.includes("--check");
let bad = 0;
for (const f of FILES) {
  const text = readFileSync(join(FROM, f), "utf8");
  let now = null;
  try { now = readFileSync(join(TO, f), "utf8"); } catch { /* missing */ }
  if (now === text) continue;
  if (check) { console.log(`differs: ${f}`); bad++; continue; }
  writeFileSync(join(TO, f), text);
  console.log(`copied: ${f}`);
}
if (check && bad) process.exit(1);
if (check) console.log("All copies match.");
