// The questions in the last answer of a finished agent (Loose Questions). The Node engine (engine/) finds them.
// No imports from Herdr, so a plain Node script can test it.
import { machineOf } from "./wall.js";

/** The agents whose sessions the engine reads: the app that Herdr reports -> the agent of the engine. */
export const SOURCES = { "claude-code": "claude", codex: "codex", antigravity: "agy", agy: "agy" };

const AT_ONCE = 2, TRIES = 2, RETRY_MS = 60000;

/** The agent and the session of a terminal: { agent, id, machine } (machine: null for this computer), or null. The labels come from Agent Resume. */
export function sessionOf(app, terminal) {
  const agent = SOURCES[app], labels = terminal?.labels ?? {}, id = labels["resume.session"];
  if (!agent || labels["resume.agent"] !== agent || typeof id !== "string" || !id) return null;
  return { agent, id, machine: machineOf(terminal.address) };
}

/** The message for the agent: each question with its answer, exactly as the card shows them. */
export function answerText(questions, labels) {
  const one = questions.length === 1;
  return questions.map((q, i) => {
    // The first character of a message can start a command of the agent ("/", "!", "#").
    const question = one ? q.question.replace(/^[^\p{L}\p{N}¿¡"“«(]+/u, "") : `${i + 1}. ${q.question}`;
    return `${question}\n→ ${labels[i] ?? ""}`;
  }).join("\n\n");
}

/** A string closes the entire answer. A partial dismissal hides just one section. */
export function visible(entry, closed, section) {
  return Boolean(entry[section]?.length && closed !== entry.key && !(closed?.key === entry.key && closed?.section === section));
}

export function dismiss(entry, closed, section) {
  const other = section === "actions" ? "questions" : "actions";
  return visible(entry, closed, other) ? { key: entry.key, section } : entry.key;
}

/**
 * Keeps the questions of each agent. `find({ agent, id, machine })` resolves with { key, questions, actions }. An agent is looked at once
 * for each turn; the engine keeps its own list, so an answer that it knows costs nothing.
 */
export class QuestionTracker {
  constructor(find, now = Date.now) {
    this.find = find;
    this.now = now;
    this.entries = new Map(); // address -> { sig, agent, id, machine, state, tries, at, key, questions, actions, picks, sending, error }
    this.running = 0;
  }

  /** Return the original entry so picks survive dismissing just the actions. */
  get(address, closed = {}) {
    const e = this.entries.get(address);
    return e?.state === "ready" && (visible(e, closed[address], "questions") || visible(e, closed[address], "actions")) ? e : null;
  }

  /** `list`: the finished agents, [{ address, agent, id, machine, turn }]. Forgets all others. Calls `changed()` after
   *  each look, and resolves when the looks that it started are done. */
  sync(list, changed) {
    const here = new Set(list.map((c) => c.address));
    for (const address of this.entries.keys()) if (!here.has(address)) this.entries.delete(address);
    for (const c of list) {
      const sig = `${c.agent}:${c.id}:${c.turn}`, old = this.entries.get(c.address);
      if (old?.sig === sig) {
        if (old.state === "failed" && old.tries < TRIES && this.now() - old.at >= RETRY_MS) old.state = "queued";
      } else if (!old?.sending) {
        this.entries.set(c.address, { sig, agent: c.agent, id: c.id, machine: c.machine ?? null, state: "queued", tries: 0, at: 0, key: null, questions: [], actions: [], picks: {}, sending: false, error: null });
      }
    }
    return this.next(changed);
  }

  next(changed) {
    const started = [];
    for (const e of this.entries.values()) if (e.state === "queued" && this.running < AT_ONCE) started.push(this.look(e, changed));
    return Promise.all(started);
  }

  async look(e, changed) {
    e.state = "busy";
    e.tries++;
    this.running++;
    try {
      const { key, questions, actions } = await this.find({ agent: e.agent, id: e.id, machine: e.machine });
      Object.assign(e, { state: "ready", key: key ?? null, questions: Array.isArray(questions) ? questions : [], actions: Array.isArray(actions) ? actions : [] });
    } catch (error) {
      Object.assign(e, { state: "failed", at: this.now() });
      console.log(`agent-wall: no look at the last answer: ${error?.message ?? error}`);
    }
    this.running--;
    changed();
    await this.next(changed);
  }
}

/**
 * Sends the answers, when the session did not go on since the card read it. `last({ agent, id, machine })`: the key of the last
 * answer now. `hc(args)`; `send(address, text)`: see sendReply. Resolves with null, or with the reason why it was not sent.
 */
export async function sendAnswers({ hc, last, send }, { address, entry, text }) {
  const CHANGED = "The agent went on. Read its last answer again.";
  try {
    const r = await hc(["get", address, "--json"]);
    if (r?.code !== 0) throw new Error(r?.stderr);
    const info = JSON.parse(r.stdout);
    if (!["done", "idle"].includes(info.status?.state) || info.labels?.["resume.session"] !== entry.id) return CHANGED;
    if ((await last({ agent: entry.agent, id: entry.id, machine: entry.machine ?? null })) !== entry.key) return CHANGED;
  } catch { return "Cannot check this agent. Open the terminal."; }
  return send(address, text);
}
