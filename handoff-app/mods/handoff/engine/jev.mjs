// Picks the tool calls and results of a conversation that a handoff keeps, with scores from Jev.
// The questions and the batches come from fast-jev-compaction (MIT, see LICENSE-fast-jev). The size
// limit is ours: the best scores fill the document until it is full.

import { collectToolCalls, estimateTokens, fitState } from "./state.mjs";
import { renderCall, renderLine, renderText } from "./document.mjs";

export const DEFAULTS = {
  keepThreshold: 0.5, // the lowest score that keeps a call or a result
  preserveRecent: 6, // the newest messages: Jev does not judge them
  maxStateTokens: 25000,
  maxRequestTokens: 30000, // Jev takes 32k in one request
  maxTokens: 40000, // the size limit of the document
  headChars: 300, // what stays of a result that is cut
};
const REQUEST_OVERHEAD_TOKENS = 20;

/** The two questions about one call: does the call stay, and does its result stay complete? */
export function questionsFor(call) {
  return {
    [`call_${call.id}`]: {
      type: "noul",
      instructions: `Tool call ${call.id} (${call.tool}) should stay in the history: knowing this call was made, with its input, still matters for what the assistant does next`,
    },
    [`result_${call.id}`]: {
      type: "noul",
      instructions: `The full output of tool call ${call.id} (${call.tool}, ${call.resultChars} chars) should stay in the history verbatim: the assistant still needs its contents and re-running the tool would not do`,
    },
  };
}

/** Splits the calls into requests. Every request carries the same complete state. */
export function batchCalls(calls, stateTokens, maxRequestTokens) {
  const room = maxRequestTokens - stateTokens - REQUEST_OVERHEAD_TOKENS;
  const batches = [];
  let current = [], used = 0;
  for (const call of calls) {
    const tokens = estimateTokens(JSON.stringify(questionsFor(call)));
    if (tokens > room) throw new Error("The conversation leaves no room for the questions to Jev.");
    if (current.length && used + tokens > room) { batches.push(current); current = []; used = 0; }
    current.push(call);
    used += tokens;
  }
  if (current.length) batches.push(current);
  return batches;
}

/** An `ask(state, questions)` that calls Jev over HTTP. It tries again once after a busy answer. */
export function jevAsker({ url, key, model = "jev-latest", fetcher = fetch, timeoutMs = 60000, waitMs = 1500 }) {
  if (!key) throw new Error("The environment variable of the Jev key is empty.");
  const body = (state, questions) => JSON.stringify({ model, state, questions });
  return async function ask(state, questions) {
    for (let attempt = 0; ; attempt++) {
      const r = await fetcher(url, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: body(state, questions),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await r.text();
      if (!r.ok) {
        if (attempt === 0 && (r.status === 429 || r.status >= 500)) { await new Promise((done) => setTimeout(done, waitMs)); continue; }
        throw new Error(`Jev answered ${r.status}: ${text.slice(0, 200)}`);
      }
      let answers = null;
      try { answers = JSON.parse(text)?.answers; } catch { /* below */ }
      if (!answers || typeof answers !== "object") throw new Error("Jev gave an answer that this mod cannot read.");
      return answers;
    }
  };
}

function score(answers, name) {
  const n = answers[name]?.noul;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new Error(`Jev gave no score for ${name}.`);
  return n;
}

/** The start of a long result, with a note about the rest. */
export function cutResult(text, headChars) {
  if (text.length <= headChars + 120) return text;
  return `${text.slice(0, headChars)}\n[… ${text.length - headChars} characters cut. Run the tool again if you need them. …]`;
}

/**
 * Chooses what stays, inside the size limit. The texts always stay. Then the calls enter with a cut
 * result, the best score first; then the results that Jev wants complete, the best score first. Every
 * other call leaves 1 line, the newest first: Jev gives low scores to all the calls of a finished
 * piece of work, and without the lines the document does not say which files changed.
 * calls: from collectToolCalls. scores: Map of call id -> { call, result } (a pinned call has 1 and 1).
 * Returns { actions: Map of tool_use_id -> "full" | "cut" | "line", tokens, textTokens }.
 */
export function fitCalls(messages, calls, scores, options) {
  const o = { ...DEFAULTS, ...options };
  const textTokens = messages.reduce((sum, m) => sum + (m.text ? estimateTokens(renderText(m)) : 0), 0);
  const results = new Map(messages.flatMap((m) => (m.toolResults ?? []).map((r) => [r.tool_use_id, r])));
  const actions = new Map();
  let tokens = textTokens;

  const items = calls.map((call) => {
    const s = scores.get(call.id) ?? { call: 1, result: 1 };
    const result = results.get(call.tool_use_id);
    const cost = (text) => estimateTokens(renderCall(call, { ...result, text }));
    return { call, wantCall: Math.max(s.call, s.result), wantResult: s.result, cut: cost(cutResult(result.text, o.headChars)), full: cost(result.text) };
  });
  // Equal scores: the newest call first.
  const best = (key) => (a, b) => b[key] - a[key] || b.call.callIndex - a.call.callIndex;
  for (const it of items.filter((x) => x.wantCall >= o.keepThreshold).sort(best("wantCall"))) {
    if (tokens + it.cut > o.maxTokens) continue;
    tokens += it.cut;
    actions.set(it.call.tool_use_id, "cut");
  }
  for (const it of items.filter((x) => x.wantResult >= o.keepThreshold && actions.has(x.call.tool_use_id)).sort(best("wantResult"))) {
    if (tokens + it.full - it.cut > o.maxTokens) continue;
    tokens += it.full - it.cut;
    actions.set(it.call.tool_use_id, "full");
  }
  for (const { call } of items.filter((x) => !actions.has(x.call.tool_use_id)).sort((a, b) => b.call.callIndex - a.call.callIndex)) {
    const cost = estimateTokens(renderLine(call, call.isError)) + 3; // 3: the heading of its message
    if (tokens + cost > o.maxTokens) break;
    tokens += cost;
    actions.set(call.tool_use_id, "line");
  }
  return { actions, tokens, textTokens };
}

/** The messages with only the calls and results that stay. */
export function applyActions(messages, actions, headChars) {
  const failed = new Set(messages.flatMap((m) => (m.toolResults ?? []).filter((r) => r.isError).map((r) => r.tool_use_id)));
  const out = [];
  for (const m of messages) {
    const toolUses = m.toolUses.filter((t) => actions.has(t.tool_use_id))
      .map((t) => (actions.get(t.tool_use_id) === "line" ? { ...t, line: true, isError: failed.has(t.tool_use_id) } : t));
    const toolResults = (m.toolResults ?? []).filter((r) => actions.has(r.tool_use_id) && actions.get(r.tool_use_id) !== "line")
      .map((r) => (actions.get(r.tool_use_id) === "full" ? r : { ...r, text: cutResult(r.text, headChars) }));
    if (!m.text && !toolUses.length && !toolResults.length) continue;
    out.push({ role: m.role, text: m.text, toolUses, ...(toolResults.length ? { toolResults } : {}) });
  }
  return out;
}

/** Asks Jev about a conversation and gives { messages, stats }. ask: see jevAsker. */
export async function pruneWithJev(messages, ask, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const calls = collectToolCalls(messages, o.preserveRecent);
  const open = calls.filter((c) => !c.pinned);
  const scores = new Map();
  let batches = [];
  if (open.length) {
    const fitted = fitState(messages, calls, { goal: "", maxStateTokens: o.maxStateTokens, preserveRecentMessages: o.preserveRecent });
    batches = batchCalls(open, fitted.tokens, o.maxRequestTokens);
    await Promise.all(batches.map(async (batch) => {
      const answers = await ask(fitted.state, Object.assign({}, ...batch.map(questionsFor)));
      for (const c of batch) scores.set(c.id, { call: score(answers, `call_${c.id}`), result: score(answers, `result_${c.id}`) });
    }));
  }
  const { actions, tokens, textTokens } = fitCalls(messages, calls, scores, o);
  const number = (action) => [...actions.values()].filter((a) => a === action).length;
  return {
    messages: applyActions(messages, actions, o.headChars),
    stats: { calls: calls.length, keptFull: number("full"), keptCut: number("cut"), lines: number("line"), dropped: calls.length - actions.size, requests: batches.length, tokens, textTokens, maxTokens: o.maxTokens, overLimit: textTokens > o.maxTokens },
  };
}

/** The conversation inside a size limit, with no Jev: the newest calls enter first. */
export function fitWithoutScores(messages, maxTokens) {
  const { actions } = fitCalls(messages, collectToolCalls(messages, 0), new Map(), { maxTokens });
  return applyActions(messages, actions, DEFAULTS.headChars);
}
