// Which cards the wall shows and in which order. No imports from Herdr, so a plain Node script can test it.
import { subagents } from "./tree.js";

export const WAITING = "waiting";
export const ORDER = ["blocked", "done", "working", WAITING, "idle"];

export const machineOf = (address) => (String(address ?? "").includes("/") ? String(address).split("/")[0] : null);

/** A sub-agent without a pane is not in agents(): this makes a card of its terminal. */
function cardOfTerminal(t, status, parent) {
  // Without a pane, Herdr gives the name of the program ("claude"), not the name that the agent reports.
  const app = typeof t.status === "object" ? t.status?.app : null;
  const name = t.agent ?? t.labels?.["resume.agent"] ?? String(t.argv?.[0] ?? "").split(/[\\/]/).pop().replace(/\.\w+$/, "");
  return {
    address: t.address, status, app: app ?? (name === "claude" ? "claude-code" : name) ?? null, title: t.title || t.name || "", space_name: parent.space_name,
    space: parent.space, tab: null, tab_name: "", pane: null, program: null, pinned: false, since: null, seq: 0, sub: true,
  };
}

/**
 * The cards of the wall, in order: { a, subs }. `subs`: the sub-agents of `a` ([{ address, name, status, depth }]).
 * `agents`: agents() with the Waiting status. `terminals`: terminals(). A sub-agent is a line in the card of
 * its parent; it also gets a card of its own while it is blocked. Inside a status, the pinned agents go first and the
 * others keep the order of `agents` (space, tab, pane), so a card does not move while its status is the same.
 */
export function wallCards(agents, terminals) {
  const byAddress = new Map(agents.map((a) => [a.address, a]));
  const parents = new Map(terminals.filter((t) => t.state === "live").map((t) => [t.address, t.parent]));
  const rootOf = (address) => {
    const seen = new Set([address]);
    let root = null;
    for (let p = parents.get(address); p && !seen.has(p); p = parents.get(p)) { seen.add(p); if (byAddress.has(p)) root = p; }
    return root;
  };
  const tree = subagents(agents, terminals);
  const cards = [], blocked = new Set();
  for (const a of agents) {
    if (rootOf(a.address)) continue;
    const rows = tree.get(a.address) ?? [];
    // Only the terminals that report a status are agents: a shell or a build that `hc run` started is not.
    const subs = rows.filter((r) => r.status).map((r) => ({
      address: r.t.address, status: r.status, depth: r.depth, name: r.t.name || r.t.title || r.t.agent || r.t.address,
    }));
    cards.push({ a, subs });
    for (const r of rows) {
      if (r.status !== "blocked" || blocked.has(r.t.address)) continue;
      blocked.add(r.t.address);
      const own = byAddress.get(r.t.address);
      cards.push({ a: own ? { ...own, status: "blocked", sub: true } : cardOfTerminal(r.t, "blocked", a), subs: [] });
    }
  }
  const rank = (c) => rankOf(c.a);
  return cards.map((c, i) => ({ c, i }))
    .sort((x, y) => rank(x.c) - rank(y.c) || Number(Boolean(y.c.a.pinned)) - Number(Boolean(x.c.a.pinned)) || x.i - y.i)
    .map((x) => x.c);
}

/**
 * Keeps the agents of a machine that went away on the wall. `seen`: a Map that this function updates (address -> agent).
 * `gone`: the names of the machines that are unavailable. Returns `agents`, plus the last known ones with `offline`.
 */
export function withOffline(agents, seen, gone) {
  const here = new Set(agents.map((a) => a.address));
  for (const [address] of seen) if (!here.has(address) && !gone.has(machineOf(address))) seen.delete(address);
  for (const a of agents) if (machineOf(a.address)) seen.set(a.address, a);
  return [
    ...agents.map((a) => (gone.has(machineOf(a.address)) ? { ...a, offline: true } : a)),
    ...[...seen.values()].filter((a) => !here.has(a.address)).map((a) => ({ ...a, offline: true })),
  ];
}

/** An agent that is finished but asked something in its last answer (see questions.js) comes after the blocked ones. */
const rankOf = (a) => { const i = ORDER.indexOf(a.status); return a.asks ? 0.5 : i < 0 ? ORDER.length : i; };

/** Splits the cards: the grid, the idle ones and the hidden ones. `need`: agents that need the person. `asked`: finished agents with Loose Questions. */
export function sections(cards, { hidden = new Set(), query = "", branchOf = () => "" } = {}) {
  const q = query.trim().toLowerCase();
  const match = ({ a }) => !q || `${a.title} ${a.program?.name ?? a.app ?? ""} ${a.space_name} ${a.tab_name} ${branchOf(a) ?? ""}`.toLowerCase().includes(q);
  const shown = cards.filter((c) => !hidden.has(c.a.address));
  const away = cards.filter((c) => hidden.has(c.a.address));
  const small = (c) => c.a.status === "idle" && !c.a.asks;
  return {
    main: shown.filter((c) => !small(c) && match(c)),
    idle: shown.filter((c) => small(c) && match(c)),
    hidden: away.filter(match),
    total: shown.length, idleTotal: shown.filter(small).length, hiddenTotal: away.length,
    need: shown.filter((c) => c.a.status === "blocked" && !c.a.offline).length,
    asked: shown.filter((c) => c.a.asks).length,
    hiddenNeed: away.some((c) => c.a.status === "blocked"),
  };
}

/** Columns and card width for a wall `width` px wide. */
export function gridOf(width, { min = 360, gap = 12 } = {}) {
  const cols = Math.max(1, Math.floor((width + gap) / (min + gap)));
  return { cols, card: Math.max(120, Math.floor((width - gap * (cols - 1)) / cols)) };
}
