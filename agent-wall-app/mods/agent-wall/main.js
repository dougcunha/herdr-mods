import { showTerminalDialog, terminalSizeButtons, withDialog, openOverlay } from "./resizable-dialog.js";
// Agent Wall for the Herdr app: every agent is a card with the last lines of its terminal, in one grid by urgency.
// One mod, its parts chosen by props.part:
//   "bar"    the top bar: count, search, lines for each card, idle and hidden agents, the buttons of the other mods,
//            layout switch, window buttons
//   "wall"   the grid of cards; it reads the screens
//   "title"  the title row of the terminal dialog (the wall opens it, see openTerminal)
//   "gear"   the menu of the settings button, a popup (the bar opens it, see openSettings)
//   "panel", "apps", "unpin": the title row of a panel dialog and the menus of the panel buttons (see dock-ui.js)
//   commands and configure: the card context menu and its settings dialog
// The parts share their state through shared().
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Textarea, TextareaState } from "gpui-base";
import { agents, terminals, panes, spaces, machines, layouts, layout, window, theme, props, shared, setShared, settings, run, hc, exec, home, appHome,
  closeOverlay, setAgentOrder, nextCommand, readTextFile, watchFolder, checking, focused } from "herdr";
import { viewSwitch } from "./view-switch.js";
import { MOD, icon, tint, mono, stop, remoteColor, iconButton, escButton, chip, segmented, searchBox, machineChip } from "./ui.js";
import { WaitingTracker } from "./waiting.js";
import { ScreenReader } from "./reader.js";
import { finishColors, lineColors, wordsOf, previewOf, remember, requestColors } from "./colors.js";
import { tailOf } from "./tail.js";
import { betweenTurns, readPrompt } from "./prompts.js";
import { sendAnswer } from "./answer.js";
import { canReply, sendReply, withoutEnter } from "./reply.js";
import { WAITING, gridOf, machineOf, sections, wallCards, withOffline } from "./wall.js";
import { QuestionTracker, answerText, sendAnswers, sessionOf, dismiss, visible } from "./questions.js";
import { cardActions } from "./actions.js";
import { dialogView, selectCommand, targetOf } from "./target.js";
import { openCommands, initCommands, commandMenu, commandDialog } from "./command-ui.js";
import { watchEntries, dockButtons, dockButton, softDock, iconsOnly, namesLabel, stepNames, togglePanel, openApps, openButtonEditor,
  initPanel, closedPanel, panelTitle, appsMenu, unpinMenu } from "./dock-ui.js";
import { demoAgents } from "./demo.js";

const KEY_OFF = "herdr-mods.disabled";
const KEY_HIDDEN_AGENTS = "herdr-mods.hiddenAgents"; // shared with agent-cards and kanban
const KEY_WAITING = "kanban.waiting"; // "on" | "off", shared with kanban
const KEY_DISMISSED = "kanban.waiting.dismissed"; // { "<terminal>": turn }, shared with kanban
const KEY_LINES = "agent-wall.lines"; // "6" | "12" | "20"
const KEY_IDLE = "agent-wall.showIdle"; // false: no idle agents
const KEY_SHOW_HIDDEN = "agent-wall.showHidden"; // true: the hidden agents show at the end
const KEY_QUERY = "agent-wall.query";
const KEY_QUESTIONS = "agent-wall.questions"; // true: look for questions in the last answer of finished agents
const KEY_WRITER = "agent-wall.questionsWriter"; // "claude" | "codex": the small model that lists them
const KEY_CLOSED = "agent-wall.questionsClosed"; // { "<terminal>": answer key or { key, section } for a partial dismissal }
const KEY_ASKED = "agent-wall.asked"; // how many agents have such questions: the wall counts them, the bar shows the number
const JEV_KEYS = ["handoff.jev", "handoff.jevKeyEnv", "handoff.jevModel", "handoff.jevUrl"]; // the provider that handoff uses
const KEY_PICKERS = "agent-wall.pickers"; // addresses with a Codex picker between turns, for the bar
const KEY_DEMO = "agent-wall.demo";

const LINES = [6, 12, 20];
const LINE_H = 16; // px of one line of a Tail
const GAP = 12;
const PAD = 14; // px around the grid
const SCROLLBAR = 6;

const SENT_MS = 4000; // the buttons stay off this long after an answer, or until the screen shows another Prompt

const modOff = (name) => { const v = shared(KEY_OFF); return Array.isArray(v) && v.includes(name); };
const kitOff = () => modOff(MOD);
const offView = () => { const o = props()?.overlay; if (o) closeOverlay(o); return div(); };
const lineCount = () => { const n = Number(shared(KEY_LINES)); return LINES.includes(n) ? n : 12; };
const showIdle = () => shared(KEY_IDLE) !== false;
const showHidden = () => shared(KEY_SHOW_HIDDEN) === true;
const questionsOn = () => shared(KEY_QUESTIONS) === true;
const closedList = () => { const v = shared(KEY_CLOSED); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
const waitingOn = () => shared(KEY_WAITING) !== "off";
const hiddenList = () => { const v = shared(KEY_HIDDEN_AGENTS); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; };
const hide = (address) => { if (!hiddenList().includes(address)) setShared(KEY_HIDDEN_AGENTS, [...hiddenList(), address]); };
const restore = (address) => setShared(KEY_HIDDEN_AGENTS, hiddenList().filter((a) => a !== address));

const STATUS = { blocked: "Needs you", done: "Done", working: "Working", [WAITING]: "Waiting", idle: "Idle" };
const statusColor = (t, status) => (status === WAITING ? remoteColor(t) : status === "idle" ? t.dim : t[status] ?? t.dim);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const layoutLabel = (name) => { const s = String(name).replace(/[-_]+/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); };

function age(since) {
  if (!since) return "";
  const m = Math.floor((Date.now() - since) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`;
}

/** Runs the Node engine that reads the last answer of a session. The text of the answer never comes to the mod. */
async function engine(action, request) {
  const r = await exec("node", ["--no-warnings", `${appHome()}/mods/${MOD}/engine/run.mjs`, action, JSON.stringify(request)], { timeout: 120000 });
  let answer = null;
  try { answer = JSON.parse(r.stdout.trim().split("\n").pop()); } catch {}
  if (!answer || answer.error) throw new Error(answer?.error ?? `Node ended with code ${r.code}`);
  return answer;
}
const findQuestions = (session) => engine("find", {
  ...session, dir: `${appHome()}/data/${MOD}/questions`, writer: shared(KEY_WRITER) ?? "claude", settings: Object.fromEntries(JEV_KEYS.map((k) => [k, shared(k) ?? null])),
});

/** The names of a card, in the order of agent-cards: the tab first, then the space. A tab without a name of its own
 *  gives the title of the agent, else the name of its program. */
function names(a) {
  const program = a.program?.name || a.app || "Agent", tab = String(a.tab_name ?? "").trim();
  const title = String(a.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim(); // without the status mark that some agents put first
  const named = tab && !/^\d+$/.test(tab) && tab !== program;
  return { head: (named ? tab : title) || program, space: a.space_name || "" };
}

function waitText(wait) {
  const shells = wait.items.filter((p) => p.kind === "shell").length, others = wait.count - shells;
  const parts = [others > 0 && plural(others, "subagent"), shells > 0 && plural(shells, "command"), wait.count === 1 && wait.items[0]?.description];
  return `Waits for ${parts.filter(Boolean).join(" · ")}`;
}

/** Gives an agent the focus of Herdr, so the buttons of the other mods (Git, CI, Specs) work in its space. */
function select(a, parent = null) {
  if (a.demo || a.offline) return;
  const command = selectCommand(a, parent, { panes: panes(), spaces: spaces() });
  if (command) run(command.name, command.args);
}

/** The real terminal in a dialog over the wall. A dialog gives the keyboard to its terminal when it opens; a "window"
 *  does not, and `pane.focus` picks the pane in the tab. The X, a click beside it or Esc (see onEscape) closes it. */
const KEY_DIALOG = "agent-wall.agentDialog"; // { id, terminal, title }: the open terminal dialog
let chatInstalled = false;
const usePanel = () => shared("agent-wall.usePanel") === true && chatInstalled && !modOff("agent-chat");
const detail = () => layout()?.children?.find(n => n.id === "wall-body")?.children?.find(n => n.id === "wall-detail");
function openTerminal(a, parent = null, requested) {
  if (a.demo || a.offline) return;
  select(a, parent); // before the dialog, which then takes the keyboard
  if (!parent && usePanel() && detail()) {
    run("agent.focus", { terminal: a.address });
    run("layout.show", { id: "wall-detail" });
    return;
  }
  showDialog(a, !parent, requested);
}

function showDialog(a, primary, requested) {
  const labels = terminals().find(t => t.address === a.address)?.labels;
  const { linked, chat } = dialogView(a, labels, primary && chatInstalled && !modOff("agent-chat"), requested);
  // The size buttons open the dialog again from this title, so it keeps the content too.
  showTerminalDialog(MOD, { part: "title", terminal: a.address, ...names(a), linked, chat, primary,
    ...(chat ? { content: { mod: "agent-chat", props: { part: "transcript", stack: "wall-dialog", dialogTerminal: a.address } } } : {}) });
}

// Layout commands address the main window. Replace only the dialog when switching.
function switchDialog(mode) {
  const opened = shared(KEY_DIALOG);
  if (!opened?.title || Boolean(opened.title.chat) === (mode === "chat")) return;
  const a = agents().find(a => a.address === opened.terminal);
  if (!a) return;
  closeOverlay(opened.id);
  showDialog(a, opened.title.primary, mode);
}

/** A click on a card: with Ctrl (Cmd) or Shift it only selects the agent, else it also opens the terminal. */
function clickCard(e, a, parent = null) {
  const m = e?.modifiers;
  if (m?.control || m?.platform || m?.shift) select(a, parent);
  else openTerminal(a, parent);
}

/** A dialog leaves Esc to its terminal. This binding takes it first, only in the terminals of this layout: the
 *  context names the layout, so the text fields and the other layouts keep their Esc. A binding cannot be removed,
 *  so onEscape sends the key on when it is not for the dialog. */
const ESCAPE = { keystroke: "escape", action: `${MOD}.escape`, context: "layout == agent-wall > Terminal" };
const escToTerminal = () => shared("agent-wall.escToTerminal") === true;

function onEscape() {
  const f = focused();
  // `pane` is set when no terminal block has the keyboard: the find bar of the dialog has it, and `terminal` is a
  // terminal of the tab behind the dialog. Never send the key there.
  const terminal = f?.pane ? null : f?.terminal;
  const opened = shared(KEY_DIALOG);
  if (opened && !kitOff() && !escToTerminal() && (!terminal || terminal === opened.terminal)) closeOverlay(opened.id);
  else if (terminal) run("terminal.send_key", { keys: "escape", terminal });
}

const MENU_ROW = 32, MENU_PAD = 5; // px: the settings menu

class AgentWall extends View {
  init(given, cx) {
    // Read props once and keep them: props() in a later callback can answer for another copy.
    this.props = (given && Object.keys(given).length ? given : props()) || {};
    this.part = ["bar", "title", "gear", "panel", "apps", "unpin", "commands", "configure"].includes(this.props.part) ? this.props.part : "wall";
    if (this.part === "configure") return initCommands(this);
    if (this.part === "panel") return initPanel(this, cx);
    if (["commands", "apps", "unpin"].includes(this.part)) return;
    if (this.part === "title" && !escToTerminal()) cx.bind_keys([ESCAPE]);
    if (this.part === "title" || this.part === "gear") return;
    this.seen = new Map();
    this.tracker = new WaitingTracker({ hc, home, exec });
    this.waitSig = null;
    this.waitBusy = false;
    cx.timer.every(30000, (cx) => {
      if (kitOff() || window()?.visible === false) return;
      if (waitingOn() && this.tracker.waits.size) this.syncWaiting(cx, true);
      cx.notify(); // keeps the ages fresh
    });
    if (this.part === "bar") this.initBar(cx);
    else this.initWall(cx);
  }

  initBar(cx) {
    this.query = InputState.new({ placeholder: "Search agents", value: String(shared(KEY_QUERY) ?? "") });
    this.query.on("change", () => setShared(KEY_QUERY, this.query.value()));
    watchEntries(this, cx);
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand());
        if (c.startsWith("panel-")) togglePanel(this, c.slice(6));
        else if (c === "apps") openApps(this);
        else if (c === "names") stepNames();
        else if (c === "buttons") openButtonEditor(this);
        else if (c === "gear") this.openSettings(cx);
        cx.notify();
      }
    });
  }

  /** Herdr calls this when the block goes. */
  async close() {
    if (this.part === "panel") closedPanel(this);
    if (this.part === "title" && this.props.overlay && shared(KEY_DIALOG)?.id === this.props.overlay) setShared(KEY_DIALOG, null);
  }

  initWall(cx) {
    this.width = 0;
    this.open = new Set(); // idle agents that show as full cards
    this.sent = new Map(); // address -> { sig, key, at }: the last answer
    this.notes = new Map(); // address -> { sig, text }: why an answer was not sent
    this.replies = new Map(); // address -> { state, open, busy, error, sentAt, last, before }: the Reply field of a card
    this.namer = this.kanban = false;
    this.questions = new QuestionTracker(findQuestions);
    this.reader = new ScreenReader(async (address) => {
      const r = await hc(["read", address, "--lines", "0"]);
      if (r?.code !== 0) throw new Error(r?.stderr || "hc read failed");
      return r.stdout ?? "";
    });
    if (checking()) return;
    this.readScreens(cx);
    cx.timer.every(1000, (cx) => {
      const panel = detail();
      if (!kitOff() && !usePanel() && panel && !panel.hidden) run("layout.hide", { id: "wall-detail" });
      this.readScreens(cx);
    });
    this.findMods(cx);
    cx.timer.every(60000, (cx) => { if (!kitOff() && window()?.visible !== false) this.findMods(cx); });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand());
        if (c === "escape") onEscape();
        else if (c === "dialog-terminal" || c === "dialog-chat") switchDialog(c.slice(7));
        else if (c.startsWith("card-")) this.menuAction(c, cx);
        else if (c === "demo") setShared(KEY_DEMO, !shared(KEY_DEMO));
        else if (c === "idle") setShared(KEY_IDLE, showIdle() ? false : null);
        else if (c === "questions") setShared(KEY_QUESTIONS, questionsOn() ? null : true);
        else if (c === "hidden") setShared(KEY_SHOW_HIDDEN, !showHidden());
        else if (c === "lines") setShared(KEY_LINES, String(LINES[(LINES.indexOf(lineCount()) + 1) % LINES.length]));
        cx.notify();
      }
    });
  }

  /** The rename button opens the tab-namer dialog, and the duplicate button the menu of kanban, as in agent-cards. */
  findMods(cx) {
    cx.spawn(async (cx) => {
      const has = async (name) => { try { return Boolean(await readTextFile(`${appHome()}/mods/${name}/mod.json`)); } catch { return false; } };
      chatInstalled = await has("agent-chat");
      const [namer, kanban] = [await has("tab-namer"), await has("kanban")];
      if (namer !== this.namer || kanban !== this.kanban) { Object.assign(this, { namer, kanban }); cx.notify(); }
    });
  }

  // ---- answers ----------------------------------------------------------------

  /** The Prompt of a blocked agent, or null when the card must not offer buttons. Parsed once for each text. */
  promptOf(a) {
    if (a.offline || (a.status !== "blocked" && !betweenTurns(a.app, a.status))) return null;
    const entry = a.demo ? null : this.reader.get(a.address), text = a.demo ? a.screen : entry?.text;
    if (text == null || entry?.failed) return null;
    const cache = (this.prompts ??= new Map()), hit = cache.get(a.address);
    if (hit?.text === text && hit.app === a.app) return hit.prompt;
    const prompt = readPrompt(a.app, text);
    cache.set(a.address, { text, app: a.app, prompt });
    return prompt;
  }

  /** True while an answer to this Prompt is on its way, so a second click sends nothing. */
  isSent(a, prompt) {
    const s = this.sent.get(a.address);
    return Boolean(s && s.sig === prompt.sig && (s.busy || Date.now() - s.at < SENT_MS));
  }

  answer(a, prompt, key, cx) {
    if (a.demo || this.isSent(a, prompt)) return;
    const s = { sig: prompt.sig, key, at: Date.now(), busy: true };
    this.sent.set(a.address, s);
    this.notes.delete(a.address);
    cx.notify();
    cx.spawn(async (cx) => {
      const problem = await sendAnswer(hc, { address: a.address, app: a.app, prompt, key });
      Object.assign(s, { busy: false, at: Date.now() });
      if (problem) {
        this.sent.delete(a.address);
        this.notes.set(a.address, { at: Date.now(), text: problem });
      }
      cx.notify();
      await cx.sleep(SENT_MS + 100);
      cx.notify(); // the buttons come back when the same Prompt is still there, and an old note goes
    });
  }

  // ---- replies ----------------------------------------------------------------

  /** Opens the Reply field of a card. The draft stays when the field closes, until it is sent or the agent goes.
   *  `text`: goes to the end of the draft. */
  openReply(a, cx, text = "") {
    if (a.demo) return;
    let r = this.replies.get(a.address);
    if (!r) {
      const state = TextareaState.new({ placeholder: "Reply. Enter sends, Shift+Enter starts a new line.", value: "" });
      state.set_auto_grow(1, 8);
      r = { state, open: false, busy: false, error: null, sentAt: 0, last: "", before: "" };
      const reply = r;
      state.on("change", (_e, cx) => {
        if (state.value() === reply.last) return;
        reply.before = reply.last;
        reply.last = state.value();
        reply.error = null;
        cx.notify();
      });
      state.on("submit", (e, cx) => {
        if (e?.shift || reply.busy) return;
        const text = withoutEnter(state.value(), state.selected_range().end, reply.last, reply.before);
        this.reply(a.address, reply, text, cx);
      });
      this.replies.set(a.address, r);
    }
    if (text) {
      const next = r.last.trim() ? `${r.last.trimEnd()}\n\n${text}` : text;
      Object.assign(r, { last: next, before: next, error: null });
      r.state.set_value(next);
      r.state.set_selected_range({ start: next.length, end: next.length });
    }
    r.open = true;
    r.state.focus();
    cx.timer.after(40, () => r.open && r.state.focus());
    cx.notify();
  }

  closeReply(r, cx) {
    r.open = false;
    r.state.blur();
    cx.notify();
  }

  reply(address, r, text, cx) {
    if (r.busy || !text.trim()) return;
    r.busy = true;
    r.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      r.error = await sendReply(exec, address, text);
      r.busy = false;
      if (this.replies.get(address) !== r) return; // the agent is gone
      // Text that the person wrote during the send stays in the field.
      const same = r.state.value().replace(/\s+/g, "") === text.replace(/\s+/g, "");
      if (!r.error) r.sentAt = Date.now();
      if (same) {
        const next = r.error ? text : "";
        Object.assign(r, { last: next, before: next, open: Boolean(r.error) });
        r.state.set_value(next);
        if (!r.error) r.state.blur();
      }
      cx.notify();
      await cx.sleep(SENT_MS + 100);
      cx.notify(); // the "Sent" note goes
    });
  }

  /** Frees the fields of the agents that are gone. */
  pruneReplies() {
    if (!this.replies.size) return;
    const live = new Set([...agents().map((a) => a.address), ...this.seen.keys()]);
    for (const [address, r] of this.replies) if (!live.has(address)) { this.replies.delete(address); r.state.release(); }
  }

  // ---- questions in the last answer ---------------------------------------------

  /** Looks at the last answer of each finished agent that shows on the wall. An agent of a machine without a connection waits. */
  syncQuestions(cx) {
    if (!questionsOn()) { if (this.questions.entries.size) { this.questions.entries.clear(); cx.notify(); } this.countAsked(); return; }
    const known = new Map(terminals().map((x) => [x.address, x])), hidden = new Set(hiddenList()), ready = this.readyMachines(), top = new Set(agents().map((a) => a.address)), list = [];
    for (const a of this.withWaiting(agents())) {
      const terminal = known.get(a.address), session = sessionOf(a.app, terminal);
      if ((a.status !== "done" && a.status !== "idle") || !session || (session.machine && !ready.has(session.machine)) || hidden.has(a.address) || top.has(terminal.parent)) continue;
      list.push({ address: a.address, turn: terminal.turn, ...session });
    }
    cx.spawn(async (cx) => { await this.questions.sync(list, () => { this.countAsked(); cx.notify(); }); });
    this.countAsked();
  }

  countAsked() {
    const n = shared(KEY_DEMO) ? 0 : this.data().asked;
    if ((shared(KEY_ASKED) ?? 0) !== n) setShared(KEY_ASKED, n || null);
  }

  /** The questions of a card: { questions, picks, … }, or null. */
  questionsOf(a) {
    if (a.demo) return a.asks ? (this.demoEntry ??= { key: "demo", questions: a.asks, actions: a.actions, picks: {}, sending: false, error: null }) : null;
    return questionsOn() ? this.questions.get(a.address, closedList()) : null;
  }

  readyMachines() { return new Set((machines() ?? []).filter((m) => m.name && m.layout === "ready").map((m) => m.name)); }

  /** Hide only the dismissed section of this answer. The list drops the terminals that are gone, but not the
   *  ones of a machine that is still loading. */
  closeQuestions(a, entry, section = "questions") {
    const live = new Set(terminals().map((x) => x.address)), ready = this.readyMachines();
    const keep = (address) => live.has(address) || (machineOf(address) && !ready.has(machineOf(address)));
    const closed = closedList();
    setShared(KEY_CLOSED, { ...Object.fromEntries(Object.entries(closed).filter(([address]) => keep(address))), [a.address]: dismiss(entry, closed[a.address], section) });
    this.countAsked();
  }

  /** The label of the chosen option of each question, undefined for the ones without a choice. */
  picked(entry) { return entry.questions.map((q, i) => q.options[entry.picks[i]]); }

  /** A click on an option: 1 question sends at once, more questions wait for the Send button. */
  pick(a, entry, index, option, cx) {
    if (a.demo || entry.sending) return;
    entry.error = null;
    entry.picks[index] = entry.questions.length > 1 && entry.picks[index] === option ? undefined : option;
    if (entry.questions.length === 1) this.sendPicked(a, entry, cx);
    else cx.notify();
  }

  sendPicked(a, entry, cx) {
    const labels = this.picked(entry);
    if (a.demo || entry.sending || labels.some((l) => !l)) return;
    Object.assign(entry, { sending: true, error: null });
    cx.notify();
    cx.spawn(async (cx) => {
      const last = async (session) => (await engine("last", session)).key;
      entry.error = await sendAnswers({ hc, last, send: (address, text) => sendReply(exec, address, text) }, { address: a.address, entry, text: answerText(entry.questions, labels) });
      entry.sending = false;
      if (!entry.error) this.closeQuestions(a, entry);
      else if (entry.questions.length === 1) entry.picks = {};
      cx.notify();
    });
  }

  // ---- data ------------------------------------------------------------------

  /** The agents with the Waiting status, as in kanban: a Claude Code agent that looks finished while its subagents run. */
  withWaiting(list) {
    if (!waitingOn() || !this.tracker.waits.size) return list;
    const turns = new Map(terminals().map((x) => [x.address, x.turn])), dismissed = shared(KEY_DISMISSED) ?? {};
    return list.map((a) => {
      const w = a.status === "done" || a.status === "idle" ? this.tracker.waits.get(a.address) : null;
      return w && w.turn === turns.get(a.address) && dismissed[a.address] !== w.turn ? { ...a, status: WAITING, wait: w } : a;
    });
  }

  /** Looks at the Claude Code agents that show as Done or Idle, when one of them changed turn. */
  syncWaiting(cx, again = false) {
    if (!waitingOn() || shared(KEY_DEMO)) { this.waitSig = null; return; }
    const turns = new Map(terminals().map((x) => [x.address, x.turn]));
    const eligible = agents().filter((a) => a.app === "claude-code" && (a.status === "done" || a.status === "idle"));
    const sig = eligible.map((a) => `${a.address}:${turns.get(a.address)}`).join("|");
    if (sig === this.waitSig && !again) return;
    if (this.waitBusy) { this.waitSig = null; return; } // look again on the next render
    const cwds = new Map(panes().map((p) => [p.pane, p.cwd]));
    const candidates = eligible.map((a) => ({ address: a.address, turn: turns.get(a.address), cwd: cwds.get(a.pane) ?? null }));
    this.waitSig = sig;
    this.waitBusy = true;
    const recheck = again ? new Set(this.tracker.waits.keys()) : new Set();
    cx.spawn(async (cx) => {
      let changed = false;
      try { changed = await this.tracker.refresh(candidates, Date.now(), recheck); } catch {}
      this.waitBusy = false;
      if (changed) cx.notify();
      if (this.waitSig === null) this.syncWaiting(cx);
    });
  }

  /** The sections of the wall (see wall.js). */
  data() {
    const query = String(shared(KEY_QUERY) ?? "");
    if (shared(KEY_DEMO)) return sections(demoAgents().map((a) => ({ a, subs: a.subs ?? [] })), { query });
    const gone = new Set((machines() ?? []).filter((m) => m.name && m.layout === "unavailable").map((m) => m.name));
    const pickers = this.part === "bar" ? new Set(shared(KEY_PICKERS) ?? []) : null;
    const list = withOffline(this.withWaiting(agents()), this.seen, gone).map((a) => {
      if (a.offline) return a;
      if (betweenTurns(a.app, a.status) && (pickers ? pickers.has(a.address) : this.promptOf(a)?.kind === "question")) {
        return { ...a, status: "blocked" };
      }
      return this.part === "wall" && this.questionsOf(a) ? { ...a, asks: true } : a;
    });
    const branches = new Map(panes().map((p) => [p.pane, p.branch]));
    return sections(wallCards(list, terminals()).map((c) => ({ ...c, a: { ...c.a, branch: branches.get(c.a.pane) ?? "" } })),
      { hidden: new Set(hiddenList()), query, branchOf: (a) => a.branch });
  }

  /** Visible cards, including compact Codex cards that can open a picker without starting a turn. */
  tailCards(d) {
    return [...d.main, ...(showIdle() ? d.idle.filter((c) => c.a.app === "codex" || this.open.has(c.a.address)) : [])];
  }

  tailData(entry, { text, rows, app, status, count }) {
    const lines = remember(entry, [text, app, status, count], (t, a, s, c) => (t == null ? [] : tailOf(t, { app: a, status: s, count: c })), "tailLines");
    const words = remember(entry, [lines, rows], (ls, rs) => lineColors(ls, rs).map((runs) => (runs?.some(([, c]) => c != null) ? wordsOf(runs) : null)), "tailWords");
    return { lines, words };
  }

  warmTail(entry, app, status) {
    if (!entry) return;
    const preview = previewOf(entry, status);
    this.tailData(entry, { text: preview?.text ?? null, rows: preview?.colors, app, status, count: lineCount() });
  }

  async readColors(changed, cx) {
    for (let i = 0; i < changed.length; i += 6) {
      const batch = changed.slice(i, i + 6);
      let rows;
      try {
        const args = ["--no-warnings", appHome() + "/mods/agent-wall/engine/colors.mjs", JSON.stringify(batch.map((a) => a.address))];
        const result = await exec("node", args, { timeout: 3000 });
        rows = JSON.parse(result.stdout);
      } catch {} // Publish the text even when the observer is unavailable.
      batch.forEach((request, j) => {
        finishColors(request, rows?.[j]);
        this.warmTail(request.entry, request.app, request.status);
      });
      cx.notify();
    }
  }

  readScreens(cx) {
    if (kitOff() || shared(KEY_DEMO) || window()?.visible === false) return;
    this.pruneReplies();
    this.syncQuestions(cx);
    const turns = new Map(terminals().map((x) => [x.address, x.turn]));
    const cards = this.tailCards(this.data());
    const list = cards.filter((c) => !c.a.offline).map(({ a }) => ({
      address: a.address, app: a.app, status: a.status, watchPicker: betweenTurns(a.app, a.status), sig: `${a.status}:${turns.get(a.address)}`, remote: Boolean(machineOf(a.address)),
    }));
    // An offline agent keeps its last text: the reader forgets only the cards that left the wall.
    const offline = cards.filter((c) => c.a.offline).map((c) => [c.a.address, this.reader.get(c.a.address)]);
    cx.spawn(async (cx) => {
      const changed = [];
      const done = this.reader.tick(list, (a, e) => { this.warmTail(e, a.app, a.status); cx.notify(); });
      for (const [address, entry] of offline) if (entry) this.reader.entries.set(address, entry);
      await done;
      const pickers = agents().filter((a) => betweenTurns(a.app, a.status) && this.promptOf(a)?.kind === "question").map((a) => a.address);
      if (JSON.stringify(pickers) !== JSON.stringify(shared(KEY_PICKERS) ?? [])) setShared(KEY_PICKERS, pickers);
      for (const { address, app, status } of list) {
        if (status === "idle" && !this.open.has(address)) continue;
        const request = requestColors(this.reader.get(address));
        if (request) changed.push({ address, app, status, ...request });
      }
      await this.readColors(changed, cx);
    });
  }

  // ---- the wall ----------------------------------------------------------------

  mark(t, status) {
    const color = statusColor(t, status), glyph = (name, size = 14) => svg(icon(name)).size(size).flex_none().text_color(color);
    if (status === "working") return glyph("spinner").spin(900);
    if (status === "blocked") return glyph("bell").loop("opacity", { from: 0.3, to: 1, period: 1100 });
    if (status === WAITING) return glyph("hourglass").loop("opacity", { from: 0.4, to: 1, period: 1800 });
    return glyph(status === "done" ? "check" : "moon");
  }

  programIcon(t, a, size) {
    const p = a.program ?? {};
    const inner = !p.icon ? svg(icon("bot")).size(size * 0.55).text_color(t.muted)
      : p.tint ? svg(p.icon).size(size * 0.55).text_color(p.color || t.foreground) : image(p.icon).size(size * 0.6);
    return div().size(size).rounded(size * 0.32).flex_none().flex().items_center().justify_center().bg(p.tile || tint(t.foreground, "14")).child(inner);
  }


  cardActions(a, hidden) {
    return cardActions(a, {
      hidden, expanded: this.open.has(a.address),
      rename: this.namer && !modOff("tab-namer"), duplicate: this.kanban && !modOff("kanban"),
    });
  }

  // The popup owns no draft or expansion state. Handle its selection in the wall.
  menuAction(command, cx) {
    const menu = this.cardMenu;
    if (!menu || !command.startsWith(menu.prefix) || kitOff()) return;
    this.cardMenu = null;
    const d = this.data();
    const card = [...d.main, ...d.idle, ...d.hidden].find(({ a }) => a.address === menu.address);
    if (!card) return;
    const id = command.slice(menu.prefix.length);
    const action = this.cardActions(card.a, d.hidden.includes(card)).find((item) => item.id === id);
    if (action && action.label === menu.labels[id]) this.act(card.a, id, cx);
  }

  act(a, id, cx) {
    switch (id) {
      case "restore": return restore(a.address);
      case "select": return select(a);
      case "reply": return this.openReply(a, cx);
      case "notwait": return setShared(KEY_DISMISSED, { ...(shared(KEY_DISMISSED) ?? {}), [a.address]: a.wait.turn });
      case "rename": return openOverlay({ mod: "tab-namer", kind: "dialog", width: 460, props: { tab: a.tab, terminal: a.address } });
      case "clone": return openOverlay({ mod: "kanban", kind: "popup", width: 270, height: 98,
        props: { part: "clone-menu", title: "Duplicate " + names(a).head, address: a.address } });
      case "pin": return run("terminal.pin", { terminal: a.address, pinned: !a.pinned });
      case "hide": return hide(a.address);
      case "expand":
        if (this.open.has(a.address)) this.open.delete(a.address); else this.open.add(a.address);
        this.readScreens(cx);
        cx.notify();
    }
  }

  /** The box of a card. It has no click of its own: only the header and the Tail open the terminal, so a click on the
   *  Reply field, an answer or a sub-agent never reaches openTerminal. */
  frame(t, a, width, hidden = false) {
    const color = statusColor(t, a.status), hot = a.status === "blocked" && !a.offline, mine = this.selected === a.address;
    return v_flex().id(`aw-card-${a.address}`).w(width).flex_none().rounded(12).overflow_hidden()
      .bg(mine ? tint(t.accent, "40") : t.surface)
      .when(mine, (e) => e.hover((s) => s.bg(tint(t.accent, "55"))))
      .border(mine ? 2 : 1).border_color(mine ? t.accent : hot ? color : a.asks ? t.accent : a.status === "done" ? tint(color, "88") : t.border)
      .on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        const actions = this.cardActions(a, hidden);
        const prefix = "card-" + Date.now() + "-";
        this.cardMenu = { prefix, address: a.address, labels: Object.fromEntries(actions.map((item) => [item.id, item.label])) };
        openCommands(a, e.position, actions, prefix);
      })
      .when(hot, (e) => e.shadow_md())
      .when(Boolean(a.offline), (e) => e.opacity(0.6))
      .on_hover((on, cx) => {
        const next = on ? a.address : this.over === a.address ? null : this.over;
        if (next !== this.over) { this.over = next; cx.notify(); }
      });
  }

  header(t, a, isHidden) {
    const { head, space } = names(a), machine = machineOf(a.address), color = statusColor(t, a.status);
    const sub = [a.sub && "Sub-agent", space !== head && space, a.branch].filter(Boolean).join(" · ");
    const mine = this.selected === a.address;
    return h_flex().id(`aw-head-${a.address}`).w_full().px(mine ? 10 : 11).py(9).gap(9).items_center().cursor_pointer()
      .when(!mine, (e) => e.hover((s) => s.bg(t.raised)))
      .on_click((e) => clickCard(e, a))
      .child(this.programIcon(t, a, 28))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().w_full().truncate().text_size(13 * this.scale).font_bold().text_color(t.foreground).child(head))
        .child(div().w_full().truncate().text_size(11 * this.scale).text_color(t.muted).child(sub || a.program?.name || a.app || "Agent")))
      .children(this.cardActions(a, isHidden)
        .filter(({ id }) => isHidden || this.over === a.address || id === "expand")
        .map(({ id, icon, label, active }) => iconButton(t, "aw-" + id + "-" + a.address, icon,
          (cx) => this.act(a, id, cx), { tooltip: label, size: 20, glyph: 12, active })))
      .when(Boolean(a.asks), (e) => e.child(svg(icon("question")).size(14).flex_none().text_color(t.accent)))
      .when(Boolean(machine), (e) => e.child(machineChip(t, `aw-machine-${a.address}`, machine, this.scale)))
      .when(Boolean(a.pinned) && this.over !== a.address, (e) => e.child(svg(icon("pin")).size(11).flex_none().text_color(t.accent)))
      .child(v_flex().flex_none().items_end().gap(1)
        .child(h_flex().gap(5).items_center()
          .child(div().text_size(11 * this.scale).font_medium().text_color(a.status === "idle" ? t.muted : color).child(a.offline ? "Offline" : STATUS[a.status] ?? a.status))
          .child(this.mark(t, a.status)))
        .child(div().text_size(10 * this.scale).text_color(t.dim).child(age(a.since))));
  }

  /** The last lines, at the bottom of a box of a fixed height: a long line wraps and pushes the first lines out. */
  tail(t, a) {
    const count = lineCount();
    let entry;
    if (a.demo) {
      const cache = (this.demoEntries ??= new Map());
      entry = cache.get(a.address);
      if (!entry) { entry = { text: a.screen }; cache.set(a.address, entry); }
      else entry.text = a.screen;
    } else {
      entry = this.reader.get(a.address);
    }
    const preview = previewOf(entry, a.status);
    const { lines, words } = this.tailData(entry, { text: preview?.text ?? null, rows: a.demo ? a.colors : preview?.colors, app: a.app, status: a.status, count });
    const empty = entry?.text != null ? "The screen is empty" : entry?.failed ? "Cannot read this terminal" : "Reading the terminal…";
    const note = a.offline || (entry?.failed && entry.text != null) ? "No connection. This is the last text." : null;
    // The inner box is a whole number of lines tall, so a line is never cut in half. Herdr rounds a line to whole
    // window px, so with a zoom of 1.1 a line is not exactly LINE_H.
    const zoom = settings().zoom || 1, lineH = Math.round(LINE_H * this.scale * zoom) / zoom;
    return div().id(`aw-tail-${a.address}`).w_full().flex_none().px(11).py(8).cursor_pointer().on_click((e) => clickCard(e, a))
      .when(this.selected !== a.address, (e) => e.bg(t.background)).border_t(1).border_color(t.border)
      .child(v_flex().w_full().h(count * lineH).overflow_hidden().justify_end()
      .font_family(mono()).text_size(11 * this.scale).line_height(`${lineH}px`).text_color(t.foreground)
      .when(!lines.length, (e) => e.child(div().text_color(t.dim).child(empty)))
      .children(lines.map((line, i) => {
        const row = div().w_full().flex_none().min_h(lineH).whitespace_normal();
        if (!words[i]) return row.child(line || " ");
        return row.flex().flex_wrap().children(words[i].map(([part, c]) =>
          div().max_w_full().text_color(typeof c === "number" ? t["ansi" + c] : c ?? t.foreground).child(part)));
      }))
      .when(Boolean(note), (e) => e.child(div().flex_none().text_color(t.blocked).child(note))));
  }

  /** The Prompt of a blocked agent with one button for each option, in place of the Tail. */
  promptBox(t, a, prompt) {
    const sent = this.isSent(a, prompt), last = this.sent.get(a.address);
    const option = (o) => {
      const mine = sent && last.key === o.key;
      return h_flex().id(`aw-answer-${a.address}-${o.key}`).w_full().px(9).py(6).gap(9).items_start().rounded(8)
        .border_1().border_color(mine ? t.accent : t.border).bg(tint(t.foreground, "0a"))
        .when(sent && !mine, (e) => e.opacity(0.5))
        .when(!sent, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).border_color(t.accent)))
        .when(o.lasting, (e) => e.tooltip("This also changes what the agent may do later"))
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.answer(a, prompt, o.key, cx); })
        .child(div().size(18 * this.scale).flex_none().rounded(5).flex().items_center().justify_center().text_size(10.5 * this.scale).font_bold()
          .bg(tint(o.lasting ? t.blocked : t.accent, "26")).text_color(o.lasting ? t.blocked : t.accent).child(o.key))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().w_full().whitespace_normal().text_size(12 * this.scale).line_height(`${17 * this.scale}px`).text_color(t.foreground).child(o.label))
          .when(Boolean(o.about), (e) => e.child(div().w_full().whitespace_normal().text_size(11 * this.scale).line_height(`${15 * this.scale}px`).text_color(t.muted).child(o.about))));
    };
    return v_flex().w_full().px(11).py(9).gap(7)
      .when(this.selected !== a.address, (e) => e.bg(t.background)).border_t(1).border_color(t.border)
      .child(div().w_full().whitespace_normal().text_size(11 * this.scale).text_color(t.dim).child(prompt.title))
      .when(Boolean(prompt.body), (e) => e.child(v_flex().w_full().px(8).py(6).rounded(7).bg(tint(t.foreground, "0f"))
        .font_family(mono()).text_size(11 * this.scale).line_height(`${16 * this.scale}px`).text_color(t.foreground)
        .children(prompt.body.split("\n").map((l) => div().w_full().min_h(16).whitespace_normal().child(l || " ")))))
      .children(prompt.text.split("\n").map((l) => div().w_full().whitespace_normal().text_size(12.5 * this.scale).line_height(`${18 * this.scale}px`).font_medium().text_color(t.foreground).child(l)))
      .child(v_flex().w_full().gap(5).children(prompt.options.map(option)));
  }

  /** The last row of a blocked agent: why an answer was not sent, and the way to the terminal. */
  blockedRow(t, a, prompt) {
    const note = this.notes.get(a.address), fresh = note && Date.now() - note.at < SENT_MS * 2;
    const text = fresh ? note.text : prompt?.long ? "Too long for the card. Read it in the terminal." : prompt ? "" : "Answer this one in the terminal.";
    return h_flex().w_full().px(11).py(7).gap(8).items_center().border_t(1).border_color(t.border)
      .child(div().flex_1().min_w(0).whitespace_normal().text_size(11 * this.scale).text_color(fresh ? t.blocked : t.dim).child(text))
      .child(h_flex().id(`aw-open-${a.address}`).min_h(24 * this.scale).px(9).gap(6).flex_none().items_center().rounded(7).text_size(11.5 * this.scale).cursor_pointer()
        .border_1().border_color(t.border).text_color(t.foreground).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); openTerminal(a, null, "terminal"); })
        .child(svg(icon("terminal")).size(12).flex_none().text_color(t.muted)).child("Open terminal"));
  }

  actionBox(t, a, entry) {
    return v_flex().w_full().px(11).py(9).gap(6).border_t(1).border_color(t.border).bg(tint(t.blocked, "0d"))
      .child(h_flex().w_full().items_center().gap(8)
        .child(div().flex_1().text_size(12 * this.scale).font_semibold().text_color(t.blocked).child("Action needed"))
        .child(div().id("aw-ack-" + a.address).px(10).py(4).rounded(6).bg(t.raised).border_1().border_color(t.border)
          .text_color(t.foreground).text_size(12 * this.scale).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip("Dismiss these actions without sending a reply")
          .on_mouse_down("left", stop).on_click((_e, cx) => {
            cx.stop_propagation();
            if (!a.demo) this.closeQuestions(a, entry, "actions");
          }).child("OK")))
      .children(entry.actions.map((text) => div().w_full().whitespace_normal().text_size(12.5 * this.scale)
        .line_height(18 * this.scale + "px").text_color(t.foreground).child(entry.actions.length > 1 ? "• " + text : text)));
  }

  /** The questions of the last answer of a finished agent, with one button for each option. The Tail stays above them. */
  questionBox(t, a, entry) {
    const { questions, picks, sending } = entry, many = questions.length > 1, missing = this.picked(entry).filter((l) => !l).length;
    const open = questions.some((q) => !q.options.length);
    const option = (i, label, n) => {
      const mine = picks[i] === n;
      return h_flex().id(`aw-pick-${a.address}-${i}-${n}`).w_full().px(9).py(6).gap(9).items_start().rounded(8)
        .border_1().border_color(mine ? t.accent : t.border).bg(mine ? tint(t.accent, "1c") : tint(t.foreground, "0a"))
        .when(sending && !mine, (e) => e.opacity(0.5))
        .when(!sending, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).border_color(t.accent)))
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.pick(a, entry, i, n, cx); })
        .child(svg(icon(mine ? "check" : many ? "circle" : "send")).size(12).mt(2).flex_none().text_color(mine ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).whitespace_normal().text_size(12 * this.scale).line_height(`${17 * this.scale}px`).text_color(t.foreground).child(label));
    };
    const small = (id, label, on, action, strong) => h_flex().id(`aw-${id}-${a.address}`).min_h(24 * this.scale).px(9).flex_none().items_center().rounded(7).text_size(11.5 * this.scale)
      .border_1().border_color(strong ? t.solid : t.border).text_color(strong ? t.solid_foreground : t.foreground).when(Boolean(strong), (e) => e.bg(t.solid))
      .when(!on, (e) => e.opacity(0.45)).when(on, (e) => e.cursor_pointer().hover((s) => (strong ? s.opacity(0.88) : s.bg(t.hover))))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); if (on) action(cx); }).child(label);
    const note = entry.error ?? (sending ? "Sending. It waits while the terminal holds text that is not sent." : open ? "One answer needs your own words." : many && missing ? `${missing} to answer` : "");
    return v_flex().w_full().px(11).py(9).gap(9).border_t(1).border_color(t.border).bg(tint(t.accent, "0d"))
      .children(questions.map((q, i) => v_flex().w_full().gap(5)
        .child(div().w_full().whitespace_normal().text_size(12.5 * this.scale).line_height(`${18 * this.scale}px`).font_medium().text_color(t.foreground).child(many ? `${i + 1}. ${q.question}` : q.question))
        .children(q.options.map((label, n) => option(i, label, n)))))
      .child(h_flex().w_full().gap(6).items_center()
        .child(div().flex_1().min_w(0).whitespace_normal().text_size(11 * this.scale).text_color(entry.error ? t.blocked : t.dim).child(note))
        .child(small("ask-close", "Dismiss", !sending, () => { if (!a.demo) this.closeQuestions(a, entry); }))
        .child(small("ask-edit", "Edit in Reply", !sending, (cx) => { if (!a.demo) this.openReply(a, cx, answerText(questions, this.picked(entry))); }))
        .when(many && !open, (e) => e.child(small("ask-send", "Send", !sending && !missing, (cx) => this.sendPicked(a, entry, cx), true))));
  }

  /** The Reply row of a card: a line to click, or the open field. `always`: show the line when the field is closed. */
  replyRow(t, a, always) {
    if (!canReply(a)) return [];
    const r = this.replies.get(a.address);
    if (!r?.open) {
      const draft = r?.last.trim(), sent = r && Date.now() - r.sentAt < SENT_MS;
      if (!always && !draft && !sent) return [];
      return [h_flex().id(`aw-reply-${a.address}`).w_full().min_h(30 * this.scale).px(11).gap(7).items_center().border_t(1).border_color(t.border).cursor_text()
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.openReply(a, cx); })
        .child(svg(icon(sent ? "check" : "reply")).size(12).flex_none().text_color(sent ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5 * this.scale).text_color(draft ? t.foreground : t.dim)
          .child(sent ? "Sent" : draft ? `Draft: ${draft.replace(/\s+/g, " ")}` : "Reply…"))];
    }
    const note = r.error ?? (r.busy ? "Sending. It waits while the terminal holds text that is not sent." : null);
    return [v_flex().id(`aw-reply-box-${a.address}`).w_full().px(9).py(8).gap(6).border_t(1).border_color(t.border).cursor_text()
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); r.state.focus(); })
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); this.closeReply(r, cx); } })
      .child(h_flex().w_full().gap(6).items_end()
        .child(div().flex_1().min_w(0).px(8).py(5).rounded(7).border_1().border_color(t.input ?? t.border).bg(t.background)
          .child(Textarea.new(r.state).w_full().text_size(12 * this.scale).text_color(t.foreground)))
        .child(r.busy ? div().size(26).flex_none().flex().items_center().justify_center().child(svg(icon("spinner")).size(14).text_color(t.accent).spin(900))
          : iconButton(t, `aw-send-${a.address}`, "send", (cx) => this.reply(a.address, r, r.state.value(), cx), { tooltip: "Send", size: 26, glyph: 14, active: Boolean(r.last.trim()) }))
        .child(iconButton(t, `aw-reply-close-${a.address}`, "close", (cx) => this.closeReply(r, cx), { tooltip: "Close. The text stays.", size: 26, glyph: 12 })))
      .when(Boolean(note), (e) => e.child(div().w_full().whitespace_normal().text_size(11 * this.scale).text_color(r.error ? t.blocked : t.dim).child(note)))];
  }

  subRow(t, a, s) {
    return h_flex().id(`aw-sub-${a.address}-${s.address}`).w_full().min_h(26 * this.scale).pl(12 + s.depth * 12).pr(11).gap(8).items_center().border_t(1).border_color(t.border)
      .hover((e) => e.bg(t.hover)).tooltip("Open the terminal of this sub-agent")
      .on_mouse_down("left", stop).on_click((e, cx) => { cx.stop_propagation(); clickCard(e, { address: s.address, title: s.name, space_name: a.space_name, demo: a.demo, offline: a.offline }, a); })
      .child(this.mark(t, s.status))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5 * this.scale).text_color(t.muted).child(s.name))
      .child(div().text_size(10.5 * this.scale).text_color(statusColor(t, s.status)).child(STATUS[s.status] ?? s.status));
  }

  card(t, { a, subs }, width) {
    const asked = a.asks ? this.questionsOf(a) : null, prompt = this.promptOf(a), blocked = a.status === "blocked" && !a.offline;
    const closed = asked && !a.demo ? closedList()[a.address] : null;
    return this.frame(t, a, width).child(this.header(t, a, false))
      .when(Boolean(a.wait), (e) => e.child(div().w_full().px(11).pb(7).truncate().text_size(11 * this.scale).text_color(statusColor(t, WAITING)).child(waitText(a.wait))))
      .child(prompt && !prompt.long ? this.promptBox(t, a, prompt) : this.tail(t, a))
      .when(blocked, (e) => e.child(this.blockedRow(t, a, prompt)))
      .when(Boolean(asked && visible(asked, closed, "actions")), (e) => e.child(this.actionBox(t, a, asked)))
      .when(Boolean(asked && visible(asked, closed, "questions")), (e) => e.child(this.questionBox(t, a, asked)))
      .children(this.replyRow(t, a, true))
      .children(subs.map((s) => this.subRow(t, a, s)));
  }

  compactCard(t, { a, subs }, width, isHidden) {
    return this.frame(t, a, width, isHidden).child(this.header(t, a, isHidden)).children(isHidden ? [] : this.replyRow(t, a, false)).children(subs.map((s) => this.subRow(t, a, s)));
  }

  heading(t, label, count, action) {
    return h_flex().w_full().gap(8).items_center().pt(4)
      .child(div().text_size(12).font_medium().text_color(t.muted).child(`${label} · ${count}`))
      .child(div().h(1).flex_1().bg(t.border))
      .when(Boolean(action), (e) => e.child(action));
  }

  wall(t, cx) {
    const d = this.data(), idle = showIdle() ? d.idle : [], hidden = showHidden() ? d.hidden : [];
    if (!shared(KEY_DEMO)) setAgentOrder([...d.main, ...d.idle].filter((c) => !c.a.offline).map((c) => c.a.address));
    this.selected = shared(KEY_DEMO) ? "demo3" : targetOf({ focused: focused(), panes: panes(), spaces: spaces() })?.terminal;
    this.scale = Math.max(80, Math.min(160, Number(shared("agent-wall.fontScale")) || 100)) / 100;
    const min = Math.max(280, Math.min(960, Number(shared("agent-wall.width")) || 360));
    const { card: width } = gridOf(Math.max(0, this.width - PAD * 2 - SCROLLBAR), { min, gap: GAP });
    const row = (children) => h_flex().w_full().flex_wrap().items_start().gap(GAP).children(children);
    const query = String(shared(KEY_QUERY) ?? "").trim();
    const nothing = !d.main.length && !idle.length && !hidden.length;
    const restoreAll = d.hidden.length > 1 ? div().id("aw-restore-all").px(8).py(3).rounded(6).text_size(11).text_color(t.accent).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click(() => { const gone = new Set(d.hidden.map((c) => c.a.address)); setShared(KEY_HIDDEN_AGENTS, hiddenList().filter((a) => !gone.has(a))); })
      .child("Restore all") : null;
    return div().id("agent-wall").size_full().min_h(0).min_w(0).text_color(t.foreground)
      .on_size_change((size, cx) => {
        const w = Math.round(size.width / (settings().zoom || 1));
        if (w !== this.width) { this.width = w; cx.notify(); }
      })
      .when(this.width > 0, (e) => e.child(div().id("aw-scroll").size_full().overflow_y_scrollbar().child(v_flex().w_full().p(PAD).gap(GAP)
        .when(nothing, (e) => e.child(this.emptyState(t, d, query)))
        .when(d.main.length > 0, (e) => e.child(row(d.main.map((c) => this.card(t, c, width)))))
        .when(idle.length > 0, (e) => e.child(this.heading(t, "Idle", idle.length))
          .child(row(idle.map((c) => (this.open.has(c.a.address) ? this.card(t, c, width) : this.compactCard(t, c, width, false))))))
        .when(hidden.length > 0, (e) => e.child(this.heading(t, "Hidden", hidden.length, restoreAll))
          .child(row(hidden.map((c) => this.compactCard(t, c, width, true))))))));
  }

  emptyState(t, d, query) {
    const [title, hint] = query ? ["No agent matches the search", "Clear the search box to see all agents."]
      : d.idleTotal ? [`${plural(d.idleTotal, "idle agent")}, not shown`, "Click Idle in the bar to show them."]
      : d.hiddenTotal ? ["All agents are hidden", "Click Hidden in the bar to show them."]
      : ["No agents yet", "Click New agent in the bar to start one."];
    return v_flex().w_full().py(80).gap(6).items_center()
      .child(svg(icon("bot")).size(28).text_color(t.dim))
      .child(div().text_size(14).font_medium().child(title))
      .child(div().text_size(12).text_color(t.muted).child(hint));
  }

  // ---- the bar -------------------------------------------------------------------

  /** One button for each layout: the one to go back to, the layout.switch entries of dock/panels.json, and this one. */
  layoutSwitch(t, names) {
    const all = layouts(), here = shared("layout"), items = [];
    const add = (name, label, symbol) => { if (all.includes(name) && !items.some((i) => i.name === name)) items.push({ name, label, symbol }); };
    const switches = this.entries.filter((e) => e.opens === "command" && e.run === "layout.switch" && e.args?.name);
    const own = new Set(switches.map((e) => e.args.name)); // these have their own button
    const back = [shared("layout.previous"), "main-dock", "main", ...all].find((n) => typeof n === "string" && n !== here && !own.has(n) && all.includes(n));
    if (back) add(back, layoutLabel(back), icon("layout-main"));
    for (const e of switches) if (!modOff(e.args.name)) add(e.args.name, e.label, e.icon);
    add(here, layoutLabel(here), icon("wall"));
    return softDock(t, items.map((it) => dockButton(t, `aw-layout-${it.name}`,
      { label: it.label, symbol: it.symbol, on: it.name === here, names, tooltip: it.name === here ? `${it.label} (shown now)` : `Go to ${it.label}` },
      () => {
        if (it.name === here) return;
        setShared("layout.previous", here);
        run("layout.switch", { name: it.name });
      })));
  }

  windowButtons(t) {
    const w = window(), win = w?.platform === "windows";
    if (!w?.buttons) return [];
    const button = (id, glyph, action) => div().id(id).size(28).flex_none().flex().items_center().justify_center().rounded(7).text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop).on_click(action).child(glyph);
    return [h_flex().flex_none().gap(2).items_center()
      .child(button("aw-min", win ? svg(icon("win-min")).size(16) : "−", () => run("window.minimize")))
      .child(button("aw-max", win ? svg(icon(w.maximized ? "win-restore" : "win-max")).size(16) : "□", () => run("window.maximize")))
      .child(button("aw-close", svg(icon(win ? "win-close" : "close")).size(win ? 16 : 13), () => run("window.close")))];
  }

  /** The selected space, beside the buttons that work in it. */
  targetChip(t, names) {
    const to = targetOf({ focused: focused(), panes: panes(), spaces: spaces() });
    if (!to) return [];
    const where = [to.space, to.branch].filter(Boolean).join(" · ");
    return [h_flex().id("aw-target").h(30).max_w(names ? 260 : 150).px(9).gap(6).flex_none().items_center().rounded(9).text_size(12)
      .bg(tint(t.accent, "1c")).border_1().border_color(tint(t.accent, "66")).text_color(t.foreground)
      .tooltip(`The buttons of the bar work in ${where}${to.machine ? ` on ${to.machine}` : ""}. Ctrl+click or Shift+click a card to select its space without opening the terminal.`)
      .child(svg(icon("target")).size(13).flex_none().text_color(t.accent))
      .child(div().min_w(0).truncate().child(names ? where : to.space))];
  }

  /** The settings button: a menu with the settings of Herdr, the names of the bar buttons, the editor of the bar
   *  buttons (a menu of kanban) and PowerMods. */
  openSettings(cx) {
    cx.spawn(async () => {
      const has = async (name) => { try { return !modOff(name) && Boolean(await readTextFile(`${appHome()}/mods/${name}/mod.json`)); } catch { return false; } };
      const hub = await has("mods-hub"), editor = await has("kanban");
      openOverlay({ mod: MOD, kind: "popup", width: 230, height: MENU_PAD * 2 + MENU_ROW * (2 + Number(hub) + Number(editor)), props: { part: "gear", hub, editor } });
    });
  }

  bar(t) {
    const off = kitOff(), names = !iconsOnly(this.barW), lights = window()?.platform === "macos" ? 76 : 14;
    const root = h_flex().id("aw-bar").size_full().min_w(0).pl(lights).pr(10).gap(10).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_size_change((size, cx) => {
        const w = Math.round(size.width); // not divided by the zoom: the Dock and Kanban bars compare the same number
        if (w !== this.barW) { this.barW = w; cx.notify(); }
      });
    // Off: the bar keeps the way out of this layout.
    if (off) return root.child(div().flex_1().text_size(12).text_color(t.muted).child("Agent Wall is off. Turn it on in PowerMods.")).child(this.layoutSwitch(t, names)).children(this.windowButtons(t));
    const d = this.data(), lines = lineCount(), asked = shared(KEY_DEMO) ? d.asked : Number(shared(KEY_ASKED)) || 0;
    return root
      .child(div().size(28).rounded(9).flex_none().flex().items_center().justify_center().bg(tint(d.need ? t.blocked : t.accent, "26"))
        .child(svg(icon(d.need ? "bell" : "wall")).size(15).text_color(d.need ? t.blocked : t.accent)))
      .child(v_flex().flex_none()
        .child(div().text_size(13).font_medium().text_color(t.foreground).child("Agent Wall"))
        .child(h_flex().text_size(11).text_color(d.need ? t.blocked : t.dim)
          .child(d.need ? `${plural(d.total, "agent")} · ${d.need} need${d.need === 1 ? "s" : ""} you` : plural(d.total, "agent"))
          .when(asked > 0, (e) => e.child(div().id("aw-asked").pl(4).text_color(t.accent).tooltip("Finished agents with questions or actions for you").child(`· ${asked} to review`)))))
      .child(h_flex().id("aw-tools").flex_1().min_w(0).gap(10).items_center().overflow_x_scrollbar()
        .child(searchBox(t, "aw-search", this.query, () => { this.query.set_value(""); setShared(KEY_QUERY, ""); }))
        .child(segmented(t, LINES.map((n) => ({ id: `aw-lines-${n}`, label: `${n} lines`, active: n === lines, tooltip: `Show the last ${n} lines on each card`, onClick: () => setShared(KEY_LINES, String(n)) }))))
        .child(chip(t, "aw-idle", { label: "Idle", symbol: "moon", count: d.idleTotal, on: showIdle(), tooltip: showIdle() ? "Hide all idle agents" : "Show the idle agents" },
          () => setShared(KEY_IDLE, showIdle() ? false : null)))
        .when(d.hiddenTotal > 0, (e) => e.child(chip(t, "aw-hidden", { label: "Hidden", symbol: "eye-off", count: d.hiddenTotal, on: showHidden(), alert: d.hiddenNeed,
          tooltip: showHidden() ? "Close the hidden agents" : "Show the agents that you hid" }, () => setShared(KEY_SHOW_HIDDEN, !showHidden())))))
      .child(h_flex().id("aw-new").h(28).px(11).gap(6).flex_none().items_center().rounded(8).text_size(12).font_medium().cursor_pointer()
        .bg(t.solid).text_color(t.solid_foreground).hover((s) => s.opacity(0.88)).on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))
        .child(svg(icon("bot")).size(14).text_color(t.solid_foreground)).child("New agent"))
      // The same order and gaps as in the Dock and Kanban bars, so the buttons stay in place when the layout changes.
      .child(h_flex().flex_none().gap(6).items_center().children(this.targetChip(t, names)).children(dockButtons(t, this, names))
        .child(iconButton(t, "aw-settings", "settings", (cx) => this.openSettings(cx), { tooltip: "Settings" }))
        .child(this.layoutSwitch(t, names)).children(this.windowButtons(t)));
  }

  // ---- the settings menu -------------------------------------------------------------

  gearMenu(t) {
    const close = () => closeOverlay(props()?.overlay ?? this.props.overlay);
    const row = (id, symbol, label, action, value = null) => h_flex().id(`aw-gear-${id}`).w_full().h(MENU_ROW).px(10).gap(10).flex_none().items_center().rounded(6).cursor_pointer()
      .text_size(13).text_color(t.foreground).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); action(); if (!value) close(); })
      .child(svg(icon(symbol)).size(15).flex_none().text_color(t.muted)).child(div().flex_1().min_w(0).truncate().child(label))
      .when(Boolean(value), (e) => e.child(div().h(18).px(6).flex_none().flex().items_center().rounded(5).text_size(10.5).font_medium().bg(tint(t.accent, "1f")).text_color(t.accent).child(value ?? "")));
    return v_flex().id("aw-gear").w_full().p(MENU_PAD)
      .child(row("herdr", "settings", "Herdr settings", () => run("app.settings", { section: "look" }))) // the themes are there
      .child(row("names", "density", "Button names", stepNames, namesLabel()))
      .when(Boolean(this.props.editor), (e) => e.child(row("buttons", "buttons", "Bar buttons", () => run(`${MOD}.buttons`))))
      .when(Boolean(this.props.hub), (e) => e.child(row("mods", "mods", "PowerMods", () => {
        setShared("mods-hub", { ...(shared("mods-hub") ?? {}), tab: "settings", section: MOD });
        run("mod.open", { name: "mods-hub" });
      })));
  }

  // ---- the title row of the terminal dialog ------------------------------------------

  title(t) {
    const a = agents().find((x) => x.address === this.props.terminal), status = a?.status;
    return h_flex().id("aw-title").size_full().pl(12).pr(6).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .when(Boolean(status), (e) => e.child(this.mark(t, status)))
      .child(div().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child(this.props.head ?? "Terminal"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(this.props.space ?? ""))
      .when(!this.props.chat && !escToTerminal(), (e) => e.child(escButton(t, "aw-title-esc", this.props.terminal, "Send Esc", "Send Esc to the agent: stops its work or closes its menu")))
      .when(this.props.linked && (!modOff("agent-chat") || this.props.chat), e =>
        e.child(viewSwitch(t, this.props.chat, mode => run("agent-wall.dialog-" + mode))))
      .child(terminalSizeButtons(MOD, this.props, t))
      .child(iconButton(t, "aw-title-close", "close", () => closeOverlay(props()?.overlay ?? this.props.overlay), { tooltip: `Close the terminal${escToTerminal() ? "" : " (Esc)"}. The agent keeps running.`, size: 26, glyph: 13 }));
  }

  render(cx) {
    const t = theme();
    if (this.part === "commands") return kitOff() ? offView() : commandMenu(t, this);
    if (this.part === "configure") return kitOff() ? offView() : commandDialog(t, this);
    if (this.part === "title") return kitOff() ? offView() : this.title(t);
    if (this.part === "gear") return kitOff() ? offView() : this.gearMenu(t);
    if (this.part === "panel") return kitOff() ? offView() : panelTitle(t, this);
    if (this.part === "apps") return kitOff() ? offView() : appsMenu(t, this);
    if (this.part === "unpin") return kitOff() ? offView() : unpinMenu(t, this);
    if (kitOff()) return this.part === "bar" ? this.bar(t) : offView();
    this.syncWaiting(cx);
    return this.part === "bar" ? this.bar(t) : this.wall(t, cx);
  }
}

export default withDialog(AgentWall, "agent-wall");
