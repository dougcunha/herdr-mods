// Copies the Skill Bundles client (skill-bundles-app/client/skills-client.js) into every mod that uses it,
// and the skill check of `issues` into `pilot`.
// `--check`: copies nothing, and exits with 1 when a copy differs from the source.
//
//   node tools/sync-skills-client.mjs [--check]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = "skill-bundles-app/client/skills-client.js";
const TARGETS = [
  "skill-bundles-app/mods/skill-bundles/skills-client.js",
  "powermods-core-app/mods/powermods-core/skills-client.js",
  "issues-app/mods/issues/skills-client.js",
  "pilot-app/mods/pilot/skills-client.js",
];
// The skill check of the Start agent dialog, which Pilot shows in its task editor.
const SHARED = ["skill-check.js", "skill-check-model.js"];
const COPIES = [
  ...TARGETS.map((to) => [SOURCE, to]),
  ...SHARED.map((f) => [`issues-app/mods/issues/${f}`, `pilot-app/mods/pilot/${f}`]),
];

const check = process.argv.includes("--check");
let bad = 0;
for (const [from, t] of COPIES) {
  const text = readFileSync(join(root, from), "utf8");
  const file = join(root, t);
  let now = null;
  try { now = readFileSync(file, "utf8"); } catch (e) { if (e?.code !== "ENOENT") throw e; }
  if (now === text) continue;
  if (check) { console.log(`differs: ${t}`); bad++; continue; }
  writeFileSync(file, text);
  console.log(`copied: ${t}`);
}
if (check && bad) process.exit(1);
if (check) console.log("All copies match.");
