import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { codexReceipt, readSession } from "./readers.mjs";
import { transcript } from "./transcript.mjs";
import { createHash } from "node:crypto";

import { pageImages } from "./images.mjs";
import { fileURLToPath } from "node:url";

async function page(request, images) {
  if (request.receipt && request.agent === "codex") return codexReceipt(request.id, request.rev);
  const session = await readSession({ agent: request.agent, id: request.id, revision: request.rev, attach: images?.attach });
  if (!session) return { rev: request.rev };
  if (request.receipt) {
    const users = session.messages.filter(m => m.role === "user" && m.text);
    return { count: users.length, last: users.at(-1)?.text.slice(0, 48000) || "" };
  }
  const data = transcript(session, request.end);
  const rev = session.stamp || createHash("sha256").update(JSON.stringify(data)).digest("hex");
  if (rev === request.rev) return { rev };
  images?.stage(data.items, session.meta.cwd);
  return { ...data, rev };
}

// Use Herdr's existing transport, including indirect machines. No remote daemon,
// project path, SSH configuration or second agent process is needed.
function remote(request) {
  const source = ["readers", "transcript"].map(name => readFileSync(new URL("./" + name + ".mjs", import.meta.url), "utf8")).join("\n");
  const input = source + '\nimport { createHash } from "node:crypto";\n' + page.toString() +
    "\ntry { console.log(JSON.stringify(await page(" + JSON.stringify(request) + "))); } catch(e) {console.log(JSON.stringify({error:e.message}))}";
  const child = spawn("hc", ["exec", "-i", "--on", request.machine, "--timeout", "12", "node", "--no-warnings", "--input-type=module", "-"], { windowsHide: true });
  child.stdout.pipe(process.stdout);
  child.stderr.pipe(process.stderr);
  child.stdin.on("error", () => {});
  child.on("close", code => { process.exitCode = code ?? 1; });
  child.stdin.end(input);
}

try {
  const [agent, id, machine, end, rev] = process.argv.slice(2);
  const request = { agent, id, machine, receipt: end === "receipt", end: end ? Number(end) : null, rev };
  if (machine) remote(request);
  else console.log(JSON.stringify(await page(request, pageImages(fileURLToPath(new URL("../../../", import.meta.url))))));
} catch (e) { console.log(JSON.stringify({ error: e.message })); }
