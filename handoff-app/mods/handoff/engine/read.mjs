// Reads a session. This file, readers.mjs, document.mjs and state.mjs are all that goes to another
// machine: node read.mjs <action> <request as JSON>
//   info: { agent, id } -> { meta, tokens, messages }   the facts of a session, for the dialog
//   read: { agent, id } -> { meta, messages }           the whole conversation
// It prints one line of JSON. On a problem that line is { error } and the exit code is 1.

import { readSession } from "./readers.mjs";
import { estimateTokens } from "./state.mjs";
import { renderText } from "./document.mjs";

/** The facts of a session for the dialog. */
export function describe(session) {
  const tokens = session.messages.reduce((sum, m) => sum + (m.text ? estimateTokens(renderText(m)) : 0), 0);
  return { meta: session.meta, tokens, messages: session.messages.length };
}

export async function read(action, request) {
  const session = await readSession(request);
  if (action === "read") return session;
  if (action === "info") return describe(session);
  throw new Error(`Unknown action: ${action}`);
}

/** Runs `work(action, request)` with the arguments of the program and prints its answer. */
export async function answer(work) {
  let result;
  try {
    result = await work(process.argv[2], JSON.parse(process.argv[3] ?? "{}"));
  } catch (e) {
    result = { error: String(e?.message ?? e) };
    process.exitCode = 1;
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (/[\\/]read\.mjs$/.test(process.argv[1] ?? "")) await answer(read);
