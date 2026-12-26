// The calls of the Node engine (engine/hub.mjs).

import { exec } from "herdr";
import { dataFolder, modFolder } from "./settings.js";

const lastLine = (text) => (text ?? "").trim().split("\n").pop() ?? "";

export async function engine(action, request = {}, timeout = 60000) {
  let r;
  try {
    r = await exec("node", ["--no-warnings", `${modFolder()}/engine/hub.mjs`, action, JSON.stringify({ dir: dataFolder(), ...request })], { timeout });
  } catch (e) {
    if (/tim(ed|e) ?out/i.test(String(e?.message ?? e))) throw new Error("The read took too long and was stopped.");
    throw new Error("Session Hub needs Node.js 22.5 or newer on this computer.");
  }
  let answer = null;
  try { answer = JSON.parse(lastLine(r.stdout)); } catch { /* below */ }
  if (!answer) throw new Error(lastLine(r.stderr) || `Node ended with code ${r.code} and no answer.`);
  if (answer.error) throw new Error(answer.error);
  return answer;
}
