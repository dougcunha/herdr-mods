// Pure autocomplete engine for `/` commands and `$` skills in the composer.

const SLASH_AGENTS = new Set(["claude", "agy", "opencode"]);

export function activeToken(text, cursor, agent) {
  const source = String(text ?? "");
  const pos = Math.max(0, Math.min(Number(cursor) || 0, source.length));
  const before = source.slice(0, pos);
  const m = before.match(/(^|[\s])([/$])([A-Za-z0-9_.:-]*)$/);
  if (!m) return null;
  const trigger = m[2], query = m[3];
  const start = pos - trigger.length - query.length;
  if (agent === "codex") {
    if (trigger === "/" && start !== 0) return null;
  } else if (SLASH_AGENTS.has(agent)) {
    if (trigger !== "/") return null;
  } else {
    return null;
  }
  return { trigger, query, start, end: pos };
}

export function filterItems(items, token, limit = 8) {
  if (!token || !Array.isArray(items)) return [];
  const q = token.query.toLowerCase();
  const scored = [];
  for (const item of items) {
    if (item.trigger !== token.trigger) continue;
    const name = String(item.name ?? "").toLowerCase();
    const desc = String(item.description ?? "").toLowerCase();
    let score = 0;
    if (q) {
      if (name === q) score = 0;
      else if (name.startsWith(q)) score = 1;
      else if (name.includes(q)) score = 2;
      else if (desc.includes(q)) score = 3;
      else continue;
    }
    scored.push({ item, score, kindRank: item.kind === "skill" ? 0 : 1, name });
  }
  scored.sort((a, b) => a.score - b.score || a.kindRank - b.kindRank || a.name.localeCompare(b.name));
  return scored.slice(0, limit).map(x => x.item);
}

export function applyCompletion(text, token, item) {
  const source = String(text ?? "");
  const after = source.slice(token.end);
  const insert = item.trigger + item.name + (after.startsWith(" ") ? "" : " ");
  const next = source.slice(0, token.start) + insert + after;
  return { text: next, cursor: token.start + insert.length };
}

export class Autocomplete {
  constructor() {
    this.items = [];
    this.token = null;
    this.matches = [];
    this.selected = 0;
    this.dismissed = "";
    this.lastText = "";
    this.lastCursor = 0;
    this.lastAgent = "";
  }

  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    return this.sync(this.lastText, this.lastCursor, this.lastAgent);
  }

  sync(text, cursor, agent) {
    this.lastText = String(text ?? "");
    this.lastCursor = Math.max(0, Math.min(Number(cursor) || 0, this.lastText.length));
    this.lastAgent = agent || "";
    const token = activeToken(this.lastText, this.lastCursor, this.lastAgent);
    if (!token) {
      this.token = null;
      this.matches = [];
      this.selected = 0;
      this.dismissed = "";
      return false;
    }
    const key = token.start + ":" + token.trigger + token.query;
    if (this.dismissed === key) {
      this.token = null;
      this.matches = [];
      return false;
    }
    if (this.dismissed && this.dismissed !== key) this.dismissed = "";
    const prev = this.current();
    const matches = filterItems(this.items, token);
    if (!matches.length) {
      this.token = null;
      this.matches = [];
      this.selected = 0;
      return false;
    }
    const kept = prev ? matches.findIndex(m => m.trigger === prev.trigger && m.name === prev.name) : -1;
    this.token = token;
    this.matches = matches;
    this.selected = kept >= 0 ? kept : Math.min(this.selected, matches.length - 1);
    return true;
  }

  isOpen() {
    return !!this.token && this.matches.length > 0;
  }

  move(delta) {
    if (!this.isOpen()) return false;
    this.selected = (this.selected + delta + this.matches.length) % this.matches.length;
    return true;
  }

  dismiss() {
    if (!this.token) return false;
    this.dismissed = this.token.start + ":" + this.token.trigger + this.token.query;
    this.token = null;
    this.matches = [];
    this.selected = 0;
    return true;
  }

  reset() {
    this.token = null;
    this.matches = [];
    this.selected = 0;
    this.dismissed = "";
  }

  current() {
    return this.isOpen() ? this.matches[this.selected] : null;
  }

  accept(input, item = this.current()) {
    if (!this.token || !item) return false;
    const { text, cursor } = applyCompletion(input.value(), this.token, item);
    this.reset();
    input.set_value(text);
    input.set_selected_range({ start: cursor, end: cursor });
    this.lastText = text;
    this.lastCursor = cursor;
    return true;
  }
}
